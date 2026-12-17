<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Component\Cache\Adapter\AdapterInterface;

/**
 * CA23 à CA29 : déconnexion par fermeture du seul jeton présenté.
 */
final class LogoutTest extends ApiTestCase
{
    private const PASSWORD = 'mot-de-passe-solide';

    protected function setUp(): void
    {
        parent::setUp();
        $limiterCache = static::getContainer()->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $limiterCache);
        $limiterCache->clear();
    }

    /** @return array{string, array<string, string|null>} corps et en-têtes utiles de la dernière réponse */
    private function fingerprint(): array
    {
        $headers = $this->client->getResponse()->headers;

        return [(string) $this->client->getResponse()->getContent(), [
            'status' => (string) $this->client->getResponse()->getStatusCode(),
            'type' => $headers->get('Content-Type'),
            'www' => $headers->get('WWW-Authenticate'),
            'cache' => $headers->get('Cache-Control'),
        ]];
    }

    private function loginAgain(string $email = 'alice@example.test'): string
    {
        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(200);
        $token = $this->responseData()['token'];
        self::assertIsString($token);

        return $token;
    }

    private function userId(string $email): int
    {
        return (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]);
    }

    private function insertTask(string $email, string $title): void
    {
        $this->connection()->insert('task', [
            'owner_id' => $this->userId($email),
            'title' => $title,
            'status' => 'a_faire',
            'priority' => 'normale',
        ]);
    }

    public function testLogoutReturns204WithoutBodyAndDeletesOnlyThatTokenRow(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('POST', '/api/logout', null, $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame('', (string) $this->client->getResponse()->getContent());
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token WHERE token_hash = ?', [hash('sha256', $token)]));
    }

    public function testOldTokenIsRefusedOnTasksAndOnSecondLogoutLikeAnUnknownToken(): void
    {
        $token = $this->createUserAndToken();
        $this->jsonRequest('POST', '/api/logout', null, $token);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('GET', '/api/tasks', null, null, ['HTTP_AUTHORIZATION' => 'Bearer '.str_repeat('a', 64)]);
        $unknownOnTasks = $this->fingerprint();
        $this->jsonRequest('POST', '/api/logout', null, null, ['HTTP_AUTHORIZATION' => 'Bearer '.str_repeat('a', 64)]);
        $unknownOnLogout = $this->fingerprint();
        self::assertSame(401, $this->client->getResponse()->getStatusCode());

        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertSame($unknownOnTasks, $this->fingerprint());

        $this->jsonRequest('POST', '/api/logout', null, $token);
        self::assertSame($unknownOnLogout, $this->fingerprint());
    }

    /** @return iterable<string, array{string}> */
    public static function unusableTokens(): iterable
    {
        yield 'inconnu' => [str_repeat('a', 64)];
        yield 'mal formé' => ['jeton mal formé !'];
        yield 'vide' => [''];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('unusableTokens')]
    public function testLogoutWithUnusableTokenIsRefused(string $candidate): void
    {
        $this->createUserAndToken();

        $this->jsonRequest('POST', '/api/logout', null, null, ['HTTP_AUTHORIZATION' => 'Bearer '.$candidate]);

        self::assertResponseStatusCodeSame(401);
        self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
    }

    public function testLogoutWithoutTokenOrWithExpiredTokenIsRefused(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('POST', '/api/logout');
        self::assertResponseStatusCodeSame(401);

        $this->connection()->executeStatement('UPDATE access_token SET expires_at = :past', ['past' => time() - 1]);
        $this->jsonRequest('POST', '/api/logout', null, $token);
        self::assertResponseStatusCodeSame(401);
    }

    public function testLoginAgainGivesAWorkingTokenAndTasksAreKept(): void
    {
        $token = $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'à garder');
        $this->jsonRequest('POST', '/api/logout', null, $token);

        $new = $this->loginAgain();
        $this->jsonRequest('GET', '/api/tasks', null, $new);

        self::assertResponseStatusCodeSame(200);
        self::assertNotSame($token, $new);
        self::assertSame(['à garder'], array_column($this->responseData()['items'], 'title'));
    }

    public function testLogoutKeepsTheOtherTokenOfTheSameAccount(): void
    {
        $first = $this->createUserAndToken();
        $second = $this->loginAgain();

        $this->jsonRequest('POST', '/api/logout', null, $first);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('GET', '/api/tasks', null, $second);
        self::assertResponseStatusCodeSame(200);
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token'));
    }

    public function testLogoutDoesNotAffectAnotherAccountAndOnlyTheSentTokenCanBeClosed(): void
    {
        $alice = $this->createUserAndToken('alice@example.test');
        $bob = $this->createUserAndToken('bob@example.test');

        // Aucune donnée de la requête autre que le jeton présenté n'est lue.
        $this->jsonRequest('POST', '/api/logout?token='.$bob, ['token' => $bob, 'email' => 'bob@example.test'], $alice);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('GET', '/api/tasks', null, $bob);
        self::assertResponseStatusCodeSame(200);
        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        self::assertResponseStatusCodeSame(401);
    }

    public function testLogoutChangesNoTaskNorAccount(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $this->insertTask('alice@example.test', 'une');
        $this->insertTask('bob@example.test', 'deux');
        $tasks = 'SELECT id, owner_id, title, status, priority, due_date FROM task ORDER BY id';
        $users = 'SELECT id, email, password FROM app_user ORDER BY id';
        $tasksBefore = $this->connection()->fetchAllAssociative($tasks);
        $usersBefore = $this->connection()->fetchAllAssociative($users);

        $this->jsonRequest('POST', '/api/logout', null, $token);
        self::assertResponseStatusCodeSame(204);

        self::assertSame($tasksBefore, $this->connection()->fetchAllAssociative($tasks));
        self::assertSame($usersBefore, $this->connection()->fetchAllAssociative($users));
    }
}
