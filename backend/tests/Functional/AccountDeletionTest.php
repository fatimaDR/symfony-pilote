<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Cache\Adapter\AdapterInterface;
use Symfony\Component\RateLimiter\Policy\Window;
use Symfony\Component\RateLimiter\Storage\CacheStorage;

/**
 * CA37 à CA49 : suppression de compte, confirmation par mot de passe, limitation des essais, réinscription.
 */
final class AccountDeletionTest extends ApiTestCase
{
    private const PASSWORD = 'mot-de-passe-solide';

    private function deleteAccount(mixed $body, ?string $token, array $headers = []): void
    {
        $this->jsonRequest('POST', '/api/account/delete', $body, $token, $headers);
    }

    private function userId(string $email): int
    {
        return (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]);
    }

    private function insertTask(string $email, string $title): int
    {
        $this->connection()->insert('task', [
            'owner_id' => $this->userId($email),
            'title' => $title,
            'status' => 'a_faire',
            'priority' => 'normale',
        ]);

        return (int) $this->connection()->lastInsertId();
    }

    private function loginAgain(string $email = 'alice@example.test', string $password = self::PASSWORD): string
    {
        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => $password]);
        self::assertResponseStatusCodeSame(200);
        $token = $this->responseData()['token'];
        self::assertIsString($token);

        return $token;
    }

    /** @return array<string, list<array<string, mixed>>> contenu complet des trois tables */
    private function snapshot(): array
    {
        return [
            'users' => $this->connection()->fetchAllAssociative('SELECT * FROM app_user ORDER BY id'),
            'tokens' => $this->connection()->fetchAllAssociative('SELECT * FROM access_token ORDER BY id'),
            'tasks' => $this->connection()->fetchAllAssociative('SELECT * FROM task ORDER BY id'),
        ];
    }

    /** @return array<string, string|null> */
    private function fingerprint(): array
    {
        $response = $this->client->getResponse();

        return [
            'status' => (string) $response->getStatusCode(),
            'body' => (string) $response->getContent(),
            'type' => $response->headers->get('Content-Type'),
            'www' => $response->headers->get('WWW-Authenticate'),
            'cache' => $response->headers->get('Cache-Control'),
        ];
    }

    private function limiterStorage(): CacheStorage
    {
        $cache = static::getContainer()->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $cache);

        return new CacheStorage($cache);
    }

    private function failFiveTimes(string $token): void
    {
        for ($i = 0; $i < 5; ++$i) {
            $this->deleteAccount(['password' => 'mauvais-mot-de-passe'], $token);
            self::assertResponseStatusCodeSame(403);
        }
    }

    private function assertBlocked(): void
    {
        self::assertResponseStatusCodeSame(429);
        self::assertResponseHeaderSame('Content-Type', 'application/problem+json');
        self::assertResponseHeaderSame('Cache-Control', 'no-store, private');
        $retryAfter = $this->client->getResponse()->headers->get('Retry-After');
        self::assertMatchesRegularExpression('/^\d+$/', (string) $retryAfter);
        self::assertGreaterThanOrEqual(1, (int) $retryAfter);
        // 61 possible : le limiteur arrondit à la seconde supérieure pour ne jamais annoncer un délai trop court.
        self::assertLessThanOrEqual(61, (int) $retryAfter);
    }

    public function testDeletionReturns204WithoutBodyAndRemovesEveryRowOfTheAccount(): void
    {
        $first = $this->createUserAndToken();
        $second = $this->loginAgain();
        $this->insertTask('alice@example.test', 'une');
        $this->insertTask('alice@example.test', 'deux');
        $id = $this->userId('alice@example.test');

        $this->deleteAccount(['password' => self::PASSWORD], $first);

        self::assertResponseStatusCodeSame(204);
        self::assertSame('', (string) $this->client->getResponse()->getContent());
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user WHERE id = ?', [$id]));
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM access_token WHERE user_id = ?', [$id]));
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task WHERE owner_id = ?', [$id]));
        self::assertNotSame($first, $second);
    }

    public function testDeletionWorksForAnAccountWithoutTask(): void
    {
        $token = $this->createUserAndToken();

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));
    }

    public function testEveryTokenOfTheAccountIsRefusedLikeAnUnknownTokenAfterDeletion(): void
    {
        $first = $this->createUserAndToken();
        $second = $this->loginAgain();
        $this->deleteAccount(['password' => self::PASSWORD], $first);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('GET', '/api/tasks', null, null, ['HTTP_AUTHORIZATION' => 'Bearer '.str_repeat('a', 64)]);
        $unknown = $this->fingerprint();
        self::assertSame('401', $unknown['status']);

        foreach ([$first, $second] as $token) {
            $this->jsonRequest('GET', '/api/tasks', null, $token);
            self::assertSame($unknown, $this->fingerprint());
            $this->deleteAccount(['password' => self::PASSWORD], $token);
            self::assertSame(401, $this->client->getResponse()->getStatusCode());
        }
    }

    public function testFormerLoginIsRefusedLikeUnknownCredentials(): void
    {
        $token = $this->createUserAndToken();
        $this->deleteAccount(['password' => self::PASSWORD], $token);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('POST', '/api/login', ['email' => 'inconnu@example.test', 'password' => self::PASSWORD]);
        $unknown = $this->fingerprint();
        $this->jsonRequest('POST', '/api/login', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);

        self::assertSame('401', $unknown['status']);
        self::assertSame($unknown, $this->fingerprint());
    }

    public function testDeletionRemovesTheAttemptCounterOfTheAccount(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->userId('alice@example.test');
        $this->deleteAccount(['password' => 'mauvais-mot-de-passe'], $token);
        $this->deleteAccount(['password' => self::PASSWORD], $token);
        self::assertResponseStatusCodeSame(204);

        self::assertNull($this->limiterStorage()->fetch('account_deletion-'.$id));
    }

    public function testWrongPasswordGives403WithoutDetailsAndChangesNothing(): void
    {
        $token = $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'une');
        $before = $this->snapshot();

        $this->deleteAccount(['password' => 'mauvais-mot-de-passe'], $token);

        self::assertResponseStatusCodeSame(403);
        self::assertResponseHeaderSame('Content-Type', 'application/problem+json');
        self::assertNull($this->client->getResponse()->headers->get('WWW-Authenticate'));
        $data = $this->responseData();
        self::assertSame('Mot de passe incorrect.', $data['detail']);
        self::assertArrayNotHasKey('violations', $data);
        self::assertSame($before, $this->snapshot());
    }

    public function testTooShortPasswordIsSimplyIncorrect(): void
    {
        $token = $this->createUserAndToken();

        $this->deleteAccount(['password' => 'court'], $token);

        self::assertResponseStatusCodeSame(403);
    }

    /** @return iterable<string, array{mixed, int, list<string>}> */
    public static function invalidBodies(): iterable
    {
        yield 'champ absent' => ['{}', 422, ['password']];
        yield 'null' => [['password' => null], 422, ['password']];
        yield 'vide' => [['password' => ''], 422, ['password']];
        yield 'nombre' => [['password' => 12345678], 422, ['password']];
        yield 'booléen' => [['password' => true], 422, ['password']];
        yield 'tableau' => [['password' => ['x']], 422, ['password']];
        yield 'objet' => [['password' => ['a' => 'b']], 422, ['password']];
        yield 'JSON illisible' => ['{"password": ', 400, []];
        yield 'JSON non objet' => ['"texte"', 400, []];
    }

    #[DataProvider('invalidBodies')]
    public function testInvalidBodyIsRefusedAndChangesNothing(mixed $body, int $status, array $paths): void
    {
        $token = $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'une');
        $before = $this->snapshot();

        $this->deleteAccount($body, $token);

        self::assertResponseStatusCodeSame($status);
        if ([] !== $paths) {
            self::assertSame($paths, $this->violationPaths());
        }
        self::assertSame($before, $this->snapshot());
    }

    public function testNonJsonBodyGives415AndChangesNothing(): void
    {
        $token = $this->createUserAndToken();
        $before = $this->snapshot();

        $this->deleteAccount('password='.self::PASSWORD, $token, ['CONTENT_TYPE' => 'application/x-www-form-urlencoded']);

        self::assertResponseStatusCodeSame(415);
        self::assertSame($before, $this->snapshot());
    }

    public function testMissingBodyGives400AndChangesNothing(): void
    {
        $token = $this->createUserAndToken();
        $before = $this->snapshot();

        $this->deleteAccount(null, $token);

        self::assertResponseStatusCodeSame(400);
        self::assertSame($before, $this->snapshot());
    }

    /** @return iterable<string, array{string}> */
    public static function unusableTokens(): iterable
    {
        yield 'inconnu' => [str_repeat('a', 64)];
        yield 'mal formé' => ['jeton mal formé !'];
        yield 'vide' => [''];
    }

    #[DataProvider('unusableTokens')]
    public function testUnusableTokenGives401AndChangesNothing(string $candidate): void
    {
        $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'une');
        $before = $this->snapshot();

        $this->deleteAccount(['password' => self::PASSWORD], null, ['HTTP_AUTHORIZATION' => 'Bearer '.$candidate]);

        self::assertResponseStatusCodeSame(401);
        self::assertSame($before, $this->snapshot());
    }

    public function testMissingExpiredAndClosedTokensGive401AndChangeNothing(): void
    {
        $token = $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'une');
        $before = $this->snapshot();

        $this->deleteAccount(['password' => self::PASSWORD], null);
        self::assertResponseStatusCodeSame(401);
        self::assertSame($before, $this->snapshot());

        $this->connection()->executeStatement('UPDATE access_token SET expires_at = :past', ['past' => time() - 1]);
        $expired = $this->snapshot();
        $this->deleteAccount(['password' => self::PASSWORD], $token);
        self::assertResponseStatusCodeSame(401);
        self::assertSame($expired, $this->snapshot());

        $fresh = $this->loginAgain();
        $this->jsonRequest('POST', '/api/logout', null, $fresh);
        self::assertResponseStatusCodeSame(204);
        $closed = $this->snapshot();
        $this->deleteAccount(['password' => self::PASSWORD], $fresh);
        self::assertResponseStatusCodeSame(401);
        self::assertSame($closed, $this->snapshot());
    }

    public function testSixthAttemptIsRefusedEvenWithTheRightPasswordAndChangesNothing(): void
    {
        $token = $this->createUserAndToken();
        $this->failFiveTimes($token);
        $before = $this->snapshot();

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        $this->assertBlocked();
        self::assertSame($before, $this->snapshot());
    }

    public function testBlockIsNotAvoidedWithAnotherTokenOrAnotherAddress(): void
    {
        $token = $this->createUserAndToken();
        $other = $this->loginAgain();
        $this->failFiveTimes($token);

        $this->deleteAccount(['password' => self::PASSWORD], $other);
        $this->assertBlocked();

        $this->deleteAccount(['password' => self::PASSWORD], $other, ['REMOTE_ADDR' => '203.0.113.7']);
        $this->assertBlocked();
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));
    }

    public function testAnotherAccountIsNotBlocked(): void
    {
        $alice = $this->createUserAndToken('alice@example.test');
        $bob = $this->createUserAndToken('bob@example.test');
        $this->failFiveTimes($alice);

        $this->deleteAccount(['password' => self::PASSWORD], $bob);

        self::assertResponseStatusCodeSame(204);
    }

    public function testInvalidBodiesDoNotCountAsAttempts(): void
    {
        $token = $this->createUserAndToken();
        for ($i = 0; $i < 5; ++$i) {
            $this->deleteAccount(['password' => ''], $token);
            self::assertResponseStatusCodeSame(422);
            $this->deleteAccount('{"password": ', $token);
            self::assertResponseStatusCodeSame(400);
            $this->deleteAccount('password=x', $token, ['CONTENT_TYPE' => 'application/x-www-form-urlencoded']);
            self::assertResponseStatusCodeSame(415);
        }

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        self::assertResponseStatusCodeSame(204);
    }

    public function testAccountCanBeDeletedOnceTheWindowHasElapsed(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->userId('alice@example.test');
        $this->failFiveTimes($token);
        $this->deleteAccount(['password' => self::PASSWORD], $token);
        $this->assertBlocked();

        // Simule plus d'une minute écoulée : fenêtre pleine, datée d'il y a 61 secondes.
        $started = microtime(true) - 61;
        $window = new Window('account_deletion-'.$id, 60, 5, $started);
        $window->add(5, $started);
        $this->limiterStorage()->save($window);

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));
    }

    public function testAnotherAccountIdentifiersAndPasswordInTheBodyDeleteNothingOfHis(): void
    {
        $alice = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test', 'autre-mot-de-passe-solide');
        $bobId = $this->userId('bob@example.test');
        $this->insertTask('bob@example.test', 'à Bob');
        $bobBefore = $this->bobRows($bobId);

        $this->deleteAccount([
            'password' => 'autre-mot-de-passe-solide',
            'email' => 'bob@example.test',
            'id' => $bobId,
            'user_id' => $bobId,
        ], $alice);
        self::assertResponseStatusCodeSame(403);
        self::assertSame($bobBefore, $this->bobRows($bobId));

        $this->deleteAccount([
            'password' => self::PASSWORD,
            'email' => 'bob@example.test',
            'id' => $bobId,
        ], $alice);
        self::assertResponseStatusCodeSame(204);

        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user WHERE email = ?', ['alice@example.test']));
        self::assertSame($bobBefore, $this->bobRows($bobId));
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function bobRows(int $id): array
    {
        return [
            'users' => $this->connection()->fetchAllAssociative('SELECT * FROM app_user WHERE id = ?', [$id]),
            'tokens' => $this->connection()->fetchAllAssociative('SELECT * FROM access_token WHERE user_id = ? ORDER BY id', [$id]),
            'tasks' => $this->connection()->fetchAllAssociative('SELECT * FROM task WHERE owner_id = ? ORDER BY id', [$id]),
        ];
    }

    /** CA166, CA180 : le compte supprimé emporte étiquettes et liens ; un autre compte reste intact ; réinscription sans étiquette. */
    public function testDeletionRemovesLabelsAndLinksOfTheAccountOnlyAndRegistrationStartsWithoutLabel(): void
    {
        $token = $this->createUserAndToken();
        $bobToken = $this->createUserAndToken('bob@example.test');
        $aliceId = $this->userId('alice@example.test');
        $bobId = $this->userId('bob@example.test');
        $ids = [];
        foreach ([[$aliceId, 'a1'], [$aliceId, 'a2'], [$bobId, 'b1']] as [$owner, $name]) {
            $this->connection()->insert('label', ['owner_id' => $owner, 'name' => $name, 'name_key' => $name]);
            $ids[$name] = (int) $this->connection()->lastInsertId();
        }
        $aliceTask = $this->insertTask('alice@example.test', 'tâche alice');
        $bobTask = $this->insertTask('bob@example.test', 'tâche bob');
        $this->connection()->insert('task_label', ['task_id' => $aliceTask, 'label_id' => $ids['a1']]);
        $this->connection()->insert('task_label', ['task_id' => $bobTask, 'label_id' => $ids['b1']]);
        // Étiquette sans tâche : elle doit partir par la cascade du compte seule.

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM label WHERE owner_id = ?', [$aliceId]));
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label WHERE label_id IN (?, ?)', [$ids['a1'], $ids['a2']]));
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label WHERE task_id = ?', [$aliceTask]));
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM label'));
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label'));
        $this->jsonRequest('GET', '/api/labels', null, $bobToken);
        self::assertSame([['id' => $ids['b1'], 'name' => 'b1', 'taskCount' => 1]], $this->responseData()['items']);

        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(201);
        $newToken = $this->loginAgain();
        $this->jsonRequest('GET', '/api/labels', null, $newToken);
        self::assertSame([], $this->responseData()['items']);
    }

    /** CA180 : la cascade SQL de task_label.task_id retire les liens d'une tâche supprimée et garde l'étiquette. */
    public function testDeletingATaskRowRemovesItsLinksAndKeepsTheLabel(): void
    {
        $this->createUserAndToken();
        $this->connection()->insert('label', ['owner_id' => $this->userId('alice@example.test'), 'name' => 'x', 'name_key' => 'x']);
        $label = (int) $this->connection()->lastInsertId();
        $task = $this->insertTask('alice@example.test', 'avec lien');
        $this->connection()->insert('task_label', ['task_id' => $task, 'label_id' => $label]);

        $this->connection()->executeStatement('DELETE FROM task WHERE id = ?', [$task]);

        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label'));
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM label WHERE id = ?', [$label]));
    }

    public function testSameEmailCanRegisterAgainWithAnEmptyTaskList(): void
    {
        $token = $this->createUserAndToken();
        $oldTask = $this->insertTask('alice@example.test', 'ancienne');
        $this->deleteAccount(['password' => self::PASSWORD], $token);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(201);
        $newToken = $this->loginAgain();

        $this->jsonRequest('GET', '/api/tasks', null, $newToken);
        self::assertResponseStatusCodeSame(200);
        self::assertSame([], $this->responseData()['items']);
        $this->jsonRequest('GET', '/api/tasks/'.$oldTask, null, $newToken);
        self::assertResponseStatusCodeSame(404);
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task WHERE title = ?', ['ancienne']));
    }

    public function testAnotherVisitorGetsAFreshAccountWithTheFormerEmail(): void
    {
        $token = $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'ancienne');
        $this->deleteAccount(['password' => self::PASSWORD], $token);

        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => 'un-autre-mot-de-passe']);
        self::assertResponseStatusCodeSame(201);
        $this->jsonRequest('POST', '/api/login', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(401);
        $newToken = $this->loginAgain('alice@example.test', 'un-autre-mot-de-passe');

        $this->jsonRequest('GET', '/api/tasks', null, $newToken);
        self::assertSame([], $this->responseData()['items']);
    }

    public function testEmailStaysTakenAfterARefusedDeletion(): void
    {
        $token = $this->createUserAndToken();
        $this->deleteAccount(['password' => 'mauvais-mot-de-passe'], $token);
        self::assertResponseStatusCodeSame(403);

        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(422);
        self::assertSame(['email'], $this->violationPaths());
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

    /** @param int $failures nombre d'essais qui lèvent l'interblocage avant que le vrai repository soit appelé */
    private function replaceUsersWithDeadlockingDouble(int $failures): \stdClass
    {
        // Nouveau noyau : un service déjà créé par la première requête ne peut plus être remplacé.
        static::ensureKernelShutdown();
        $this->client = static::createClient();
        $registry = static::getContainer()->get('doctrine');
        self::assertInstanceOf(\Doctrine\Persistence\ManagerRegistry::class, $registry);
        $real = new \App\Repository\UserRepository($registry);
        $state = new \stdClass();
        $state->calls = 0;
        $double = $this->createStub(\App\Repository\UserRepository::class);
        $double->method('deleteById')->willReturnCallback(function (int $id) use ($state, $failures, $real): int {
            if (++$state->calls <= $failures) {
                throw self::deadlock();
            }

            return $real->deleteById($id);
        });
        static::getContainer()->set(\App\Repository\UserRepository::class, $double);

        return $state;
    }

    public function testDeletionIsRetriedOnceAfterADeadlock(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->userId('alice@example.test');
        $state = $this->replaceUsersWithDeadlockingDouble(1);

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame(2, $state->calls);
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user WHERE id = ?', [$id]));
    }

    public function testTwoDeadlocksInARowGive500ProblemAndKeepTheAccount(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->userId('alice@example.test');
        $state = $this->replaceUsersWithDeadlockingDouble(2);
        $limiter = static::getContainer()->get('limiter.account_deletion');
        self::assertInstanceOf(\Symfony\Component\RateLimiter\RateLimiterFactoryInterface::class, $limiter);
        $before = $limiter->create((string) $id)->consume(0)->getRemainingTokens();

        $this->deleteAccount(['password' => self::PASSWORD], $token);

        // Le réessai ne compte pas comme un second essai de mot de passe.
        self::assertSame($before - 1, $limiter->create((string) $id)->consume(0)->getRemainingTokens());

        $response = $this->client->getResponse();
        self::assertSame(500, $response->getStatusCode());
        self::assertSame('application/problem+json', $response->headers->get('Content-Type'));
        self::assertSame(2, $state->calls);
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user WHERE id = ?', [$id]));
    }
}
