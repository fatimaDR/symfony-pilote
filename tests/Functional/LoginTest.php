<?php

declare(strict_types=1);

namespace App\Tests\Functional;

/**
 * CA4 à CA6 : connexion, jeton, limitation et accès protégé.
 */
final class LoginTest extends ApiTestCase
{
    private const EMAIL = 'alice@example.test';
    private const PASSWORD = 'mot-de-passe-solide';

    private function assertProblem(int $status): void
    {
        $response = $this->client->getResponse();
        self::assertSame($status, $response->getStatusCode());
        self::assertSame('application/problem+json', $response->headers->get('Content-Type'));
        self::assertSame($status, $this->responseData()['status']);
    }

    /** @return array{string, array<string, string|null>} corps et en-têtes utiles de la dernière réponse */
    private function fingerprint(): array
    {
        $headers = $this->client->getResponse()->headers;

        return [(string) $this->client->getResponse()->getContent(), [
            'type' => $headers->get('Content-Type'),
            'www' => $headers->get('WWW-Authenticate'),
            'cache' => $headers->get('Cache-Control'),
        ]];
    }

    private function wrongLogin(string $email = self::EMAIL, string $password = 'faux'): void
    {
        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => $password]);
    }

    public function testLoginReturnsOneTokenOfTheRightShapeAndStoresOnlyItsHash(): void
    {
        $token = $this->createUserAndToken(self::EMAIL, self::PASSWORD);

        $response = $this->client->getResponse();
        self::assertSame(200, $response->getStatusCode());
        self::assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $data = $this->responseData();
        self::assertSame(['token', 'tokenType', 'expiresIn'], array_keys($data));
        self::assertSame(3600, $data['expiresIn']);
        self::assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $token);

        $rows = $this->connection()->fetchAllAssociative('SELECT token_hash, expires_at FROM access_token');
        self::assertCount(1, $rows);
        self::assertSame(hash('sha256', $token), $rows[0]['token_hash']);
        self::assertNotSame($token, $rows[0]['token_hash']);
        self::assertEqualsWithDelta(time() + 3600, (int) $rows[0]['expires_at'], 5);
    }

    public function testLoginEmailIsCaseInsensitive(): void
    {
        $this->createUserAndToken(self::EMAIL, self::PASSWORD);

        $this->jsonRequest('POST', '/api/login', ['email' => 'ALICE@Example.TEST', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(200);
    }

    public function testUnknownAccountAndWrongPasswordGiveIdenticalProblems(): void
    {
        $this->createUserAndToken(self::EMAIL, self::PASSWORD);

        $this->wrongLogin(self::EMAIL, 'faux');
        $this->assertProblem(401);
        $wrongPassword = $this->fingerprint();

        $this->wrongLogin('inconnu@example.test', 'faux');
        $this->assertProblem(401);

        self::assertSame($wrongPassword, $this->fingerprint());
        self::assertStringNotContainsString('inconnu', $wrongPassword[0]);
    }

    /** @return iterable<string, array{mixed}> */
    public static function unreadableBodies(): iterable
    {
        yield 'json cassé' => ['{"email": '];
        yield 'corps vide' => [''];
        yield 'liste' => ['[1,2]'];
        yield 'chaîne' => ['"texte"'];
        yield 'champs absents' => ['{}'];
        yield 'mauvais types' => ['{"email": 12, "password": ["x"]}'];
        yield 'null' => ['{"email": null, "password": null}'];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('unreadableBodies')]
    public function testUnreadableLoginBodyIsNever500(string $body): void
    {
        $this->client->request('POST', '/api/login', [], [], ['CONTENT_TYPE' => 'application/json'], $body);

        $status = $this->client->getResponse()->getStatusCode();
        self::assertContains($status, [400, 401]);
        $this->assertProblem($status);
    }

    public function testBrokenJsonGives400(): void
    {
        $this->jsonRequest('POST', '/api/login', '{"email": ');

        $this->assertProblem(400);
    }

    public function testSixthAttemptIsThrottledEvenWithTheRightPasswordAndCaseVariants(): void
    {
        $this->createUserAndToken(self::EMAIL, self::PASSWORD);
        $variants = ['alice@example.test', 'ALICE@example.test', 'Alice@Example.Test', 'alice@EXAMPLE.test', ' alice@example.test'];

        foreach ($variants as $email) {
            $this->wrongLogin($email);
            self::assertResponseStatusCodeSame(401);
        }

        $this->wrongLogin('aLiCe@example.test');
        $this->assertProblem(429);
        $retryAfter = $this->client->getResponse()->headers->get('Retry-After');
        self::assertNotNull($retryAfter);
        self::assertGreaterThan(0, (int) $retryAfter);

        // Le bon mot de passe pendant le blocage reste refusé, sans jeton créé.
        $before = (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token');
        $this->jsonRequest('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::PASSWORD]);
        $this->assertProblem(429);
        self::assertStringNotContainsString('token', (string) $this->client->getResponse()->getContent());
        self::assertSame($before, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token'));
    }

    public function testValidTokenReachesProtectedAreaButMissingTokenIsRejected(): void
    {
        $token = $this->createUserAndToken(self::EMAIL, self::PASSWORD);

        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertResponseStatusCodeSame(200);

        $this->jsonRequest('GET', '/api/tasks');
        $this->assertProblem(401);
        self::assertSame('Bearer', $this->client->getResponse()->headers->get('WWW-Authenticate'));
    }

    public function testApiCallsWithTokenAreNotThrottled(): void
    {
        $token = $this->createUserAndToken(self::EMAIL, self::PASSWORD);

        for ($i = 0; $i < 8; ++$i) {
            $this->jsonRequest('GET', '/api/tasks', null, $token);
            self::assertResponseStatusCodeSame(200);
        }
    }

    public function testAllInvalidTokensGiveTheSameProblem(): void
    {
        $token = $this->createUserAndToken(self::EMAIL, self::PASSWORD);
        $this->connection()->executeStatement('UPDATE access_token SET expires_at = :past', ['past' => time() - 1]);

        $this->jsonRequest('GET', '/api/tasks');
        $reference = $this->fingerprint();
        self::assertSame(401, $this->client->getResponse()->getStatusCode());

        $cases = [
            'expiré' => $token,
            'inconnu' => str_repeat('a', 64),
            'mal formé' => 'jeton mal formé !',
            'vide' => '',
        ];
        foreach ($cases as $label => $candidate) {
            $this->jsonRequest('GET', '/api/tasks', null, null, ['HTTP_AUTHORIZATION' => 'Bearer '.$candidate]);
            $this->assertProblem(401);
            self::assertSame($reference, $this->fingerprint(), $label);
        }
        self::assertSame('Bearer', $this->client->getResponse()->headers->get('WWW-Authenticate'));
    }

    public function testExpiredTokensAreDeletedAtLogin(): void
    {
        $this->createUserAndToken(self::EMAIL, self::PASSWORD);
        $this->connection()->executeStatement('UPDATE access_token SET expires_at = :past', ['past' => time() - 10]);

        $this->jsonRequest('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(200);

        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token'));
        self::assertGreaterThan(time(), (int) $this->connection()->fetchOne('SELECT expires_at FROM access_token'));
    }

    public function testRegisterAndLoginRemainPublic(): void
    {
        $this->jsonRequest('POST', '/api/register', ['email' => 'bob@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(201);

        $this->jsonRequest('POST', '/api/login', ['email' => 'bob@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(200);
        self::assertIsString($this->responseData()['token']);
    }

    public function testRegisterWorksEvenWithAnOldInvalidToken(): void
    {
        $this->jsonRequest('POST', '/api/register', ['email' => 'carl@example.test', 'password' => self::PASSWORD], null, ['HTTP_AUTHORIZATION' => 'Bearer '.str_repeat('a', 64)]);

        self::assertResponseStatusCodeSame(201);
    }

    public function testEmailVariantsFoldedByTheDatabaseCollationAreRefusedWithoutToken(): void
    {
        $this->createUserAndToken('alice@example.test', self::PASSWORD);
        $before = (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token');

        foreach (['alicé@example.test', 'aliće@example.test', 'alicè@example.test', 'ålice@example.test'] as $variant) {
            $this->jsonRequest('POST', '/api/login', ['email' => $variant, 'password' => self::PASSWORD]);
            $this->assertProblem(401);
            self::assertStringNotContainsString('token', (string) $this->client->getResponse()->getContent());
        }

        self::assertSame($before, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token'));
    }

    private static function deadlock(): \Doctrine\DBAL\Exception\DeadlockException
    {
        $driver = new class('Deadlock found when trying to get lock', 1213) extends \Exception implements \Doctrine\DBAL\Driver\Exception {
            public function getSQLState(): string
            {
                return '40001';
            }
        };

        return new \Doctrine\DBAL\Exception\DeadlockException($driver, null);
    }

    public function testLoginSucceedsWhenTheCleanupIsRolledBackByADeadlock(): void
    {
        $this->createUserAndToken(self::EMAIL, self::PASSWORD);
        // Nouveau noyau : un service déjà créé par la première requête ne peut plus être remplacé.
        static::ensureKernelShutdown();
        $this->client = static::createClient();
        $tokens = $this->createStub(\App\Repository\AccessTokenRepository::class);
        $tokens->method('deleteExpired')->willThrowException(self::deadlock());
        static::getContainer()->set(\App\Repository\AccessTokenRepository::class, $tokens);

        $this->jsonRequest('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(200);
        $token = $this->responseData()['token'];
        self::assertIsString($token);
        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertResponseStatusCodeSame(200);
    }

    public function testOtherExceptionsFromTheCleanupAreNotIgnored(): void
    {
        $this->createUserAndToken(self::EMAIL, self::PASSWORD);
        // Nouveau noyau : un service déjà créé par la première requête ne peut plus être remplacé.
        static::ensureKernelShutdown();
        $this->client = static::createClient();
        $this->client->catchExceptions(false);
        $tokens = $this->createStub(\App\Repository\AccessTokenRepository::class);
        $tokens->method('deleteExpired')->willThrowException(new \RuntimeException('autre'));
        static::getContainer()->set(\App\Repository\AccessTokenRepository::class, $tokens);

        $this->expectException(\RuntimeException::class);
        $this->jsonRequest('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::PASSWORD]);
    }
}
