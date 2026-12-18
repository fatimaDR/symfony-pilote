<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Component\Cache\Adapter\AdapterInterface;
use Symfony\Component\RateLimiter\Policy\Window;
use Symfony\Component\RateLimiter\Storage\CacheStorage;

/**
 * CA95 à CA102 : export des données du compte appelant.
 */
final class AccountExportTest extends ApiTestCase
{
    private const PASSWORD = 'mot-de-passe-long-1';
    private const ALICE = 'alice@example.com';
    private const BOB = 'bob@example.com';

    private function insertTask(string $email, string $title, ?string $description = null): void
    {
        $this->connection()->insert('task', [
            'owner_id' => (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]),
            'title' => $title,
            'description' => $description,
            'status' => 'a_faire',
            'priority' => 'normale',
        ]);
    }

    /** @return array<string, mixed> */
    private function export(string $token, string $uri = '/api/account/export'): array
    {
        $this->jsonRequest('GET', $uri, null, $token);
        self::assertResponseStatusCodeSame(200);

        return $this->responseData();
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function snapshot(): array
    {
        return [
            'users' => $this->connection()->fetchAllAssociative('SELECT * FROM app_user ORDER BY id'),
            'tasks' => $this->connection()->fetchAllAssociative('SELECT * FROM task ORDER BY id'),
            'tokens' => $this->connection()->fetchAllAssociative('SELECT * FROM access_token ORDER BY id'),
        ];
    }

    public function testExportContainsOnlyTheCallerDataWithAllTasksInStableOrder(): void
    {
        $alice = $this->createUserAndToken(self::ALICE, self::PASSWORD);
        $bob = $this->createUserAndToken(self::BOB, self::PASSWORD);
        for ($i = 1; $i <= 25; ++$i) {
            $this->insertTask(self::ALICE, sprintf('Tâche %02d <b>gras</b>', $i), 'Description à "tester" / é');
        }
        $this->insertTask(self::BOB, 'TACHE-DE-BOB');
        $before = $this->snapshot();

        $data = $this->export($alice, '/api/account/export?email='.self::BOB.'&id=999');

        self::assertSame(['exportedAt', 'account', 'labels', 'tasks'], array_keys($data));
        self::assertSame(['email' => self::ALICE], $data['account']);
        self::assertCount(25, $data['tasks']);
        self::assertSame('Tâche 25 <b>gras</b>', $data['tasks'][0]['title']);
        self::assertSame('Tâche 01 <b>gras</b>', $data['tasks'][24]['title']);
        $ids = array_column($data['tasks'], 'id');
        $sorted = $ids;
        rsort($sorted);
        self::assertSame($sorted, $ids);
        self::assertSame(['id', 'title', 'description', 'status', 'priority', 'dueDate', 'labels'], array_keys($data['tasks'][0]));
        self::assertNotFalse(\DateTimeImmutable::createFromFormat(\DATE_ATOM, $data['exportedAt']));

        $raw = (string) $this->client->getResponse()->getContent();
        self::assertStringContainsString('Tâche 25 <b>gras</b>', $raw);
        self::assertStringContainsString('"Description à \"tester\" / é"', $raw);
        foreach (['TACHE-DE-BOB', self::BOB, 'password', 'token', $alice, $bob, '$2y$', 'argon', 'owner'] as $forbidden) {
            self::assertStringNotContainsString($forbidden, $raw, $forbidden);
        }
        self::assertSame($before, $this->snapshot(), 'Rien ne doit être modifié (CA101).');

        $bobData = $this->export($bob);
        self::assertSame(self::BOB, $bobData['account']['email']);
        self::assertSame(['TACHE-DE-BOB'], array_column($bobData['tasks'], 'title'));
    }

    /** CA179 : toutes les étiquettes du compte, même inutilisées, puis `labels` dans chaque tâche. */
    public function testExportListsEveryLabelOfTheAccountAndLabelsOfEachTask(): void
    {
        $alice = $this->createUserAndToken(self::ALICE, self::PASSWORD);
        $this->createUserAndToken(self::BOB, self::PASSWORD);
        $aliceId = (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [self::ALICE]);
        $bobId = (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [self::BOB]);
        $ids = [];
        foreach ([[$aliceId, 'Travail'], [$aliceId, 'Inutilisée'], [$aliceId, 'Café'], [$bobId, 'ETIQUETTE-DE-BOB']] as [$owner, $name]) {
            $this->connection()->insert('label', ['owner_id' => $owner, 'name' => $name, 'name_key' => mb_strtolower($name)]);
            $ids[$name] = (int) $this->connection()->lastInsertId();
        }
        $this->insertTask(self::ALICE, 'Avec étiquettes');
        $withLabels = (int) $this->connection()->lastInsertId();
        $this->insertTask(self::ALICE, 'Sans étiquette');
        foreach (['Travail', 'Café'] as $name) {
            $this->connection()->insert('task_label', ['task_id' => $withLabels, 'label_id' => $ids[$name]]);
        }

        $data = $this->export($alice);

        // Trié par clé : « café » avant « inutilisée » avant « travail ». Seuls id et name sortent.
        self::assertSame([
            ['id' => $ids['Café'], 'name' => 'Café'],
            ['id' => $ids['Inutilisée'], 'name' => 'Inutilisée'],
            ['id' => $ids['Travail'], 'name' => 'Travail'],
        ], $data['labels']);
        self::assertSame([], $data['tasks'][0]['labels']);
        self::assertSame('Sans étiquette', $data['tasks'][0]['title']);
        self::assertSame([['id' => $ids['Café'], 'name' => 'Café'], ['id' => $ids['Travail'], 'name' => 'Travail']], $data['tasks'][1]['labels']);
        $raw = (string) $this->client->getResponse()->getContent();
        self::assertStringNotContainsString('ETIQUETTE-DE-BOB', $raw);
        self::assertStringNotContainsString('name_key', $raw);
        self::assertStringNotContainsString('owner', $raw);
        self::assertStringContainsString('"labels": [', $raw);
    }

    public function testAccountWithoutTaskGetsAnEmptyList(): void
    {
        $token = $this->createUserAndToken(self::ALICE, self::PASSWORD);

        $this->export($token);

        self::assertStringContainsString('"tasks": []', (string) $this->client->getResponse()->getContent());
        self::assertSame([], $this->responseData()['tasks']);
        self::assertSame([], $this->responseData()['labels']);
        self::assertStringContainsString('"labels": []', (string) $this->client->getResponse()->getContent());
    }

    public function testHeaders(): void
    {
        $token = $this->createUserAndToken(self::ALICE, self::PASSWORD);

        $this->export($token);

        $headers = $this->client->getResponse()->headers;
        self::assertSame('application/json; charset=UTF-8', $headers->get('Content-Type'));
        self::assertSame('attachment; filename="mes-donnees.json"', $headers->get('Content-Disposition'));
        self::assertSame('nosniff', $headers->get('X-Content-Type-Options'));
        self::assertTrue($headers->hasCacheControlDirective('no-store'));
    }

    public function testExportRequiresAValidToken(): void
    {
        $token = $this->createUserAndToken(self::ALICE, self::PASSWORD);

        // Jeton valide à l'origine, puis révoqué par la déconnexion : il ne doit plus servir.
        $this->jsonRequest('POST', '/api/login', ['email' => self::ALICE, 'password' => self::PASSWORD]);
        $loggedOut = (string) $this->responseData()['token'];
        $this->jsonRequest('POST', '/api/logout', null, $loggedOut);
        self::assertResponseStatusCodeSame(204);

        $cases = [
            [null, []],
            ['jeton-invente', []],
            ['', []],
            [$loggedOut, []],
            [null, ['HTTP_AUTHORIZATION' => 'Basic '.base64_encode(self::ALICE.':'.self::PASSWORD)]],
            [null, ['HTTP_AUTHORIZATION' => 'Bearer']],
        ];
        foreach ($cases as [$bad, $headers]) {
            $this->jsonRequest('GET', '/api/account/export', null, $bad, $headers);
            self::assertResponseStatusCodeSame(401);
            self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
            self::assertStringNotContainsString(self::ALICE, (string) $this->client->getResponse()->getContent());
        }

        $this->connection()->executeStatement('UPDATE access_token SET expires_at = ?', [time() - 1]);
        $this->jsonRequest('GET', '/api/account/export', null, $token);
        self::assertResponseStatusCodeSame(401);
    }

    public function testSixthRequestInAnHourIsRefusedWithRetryAfter(): void
    {
        $alice = $this->createUserAndToken(self::ALICE, self::PASSWORD);
        $bob = $this->createUserAndToken(self::BOB, self::PASSWORD);

        for ($i = 0; $i < 5; ++$i) {
            $this->export($alice);
        }
        $this->jsonRequest('GET', '/api/account/export', null, $alice);
        self::assertResponseStatusCodeSame(429);

        // Le limiteur date sa fenêtre à la microseconde et arrondit Retry-After à la seconde supérieure :
        // une fenêtre entamée à S+0,3 donne légitimement 3601 (jamais d'invitation à revenir trop tôt).
        // Pour une borne exacte, on date la fenêtre pleine à une seconde entière, comme RegisterTest.
        $cache = static::getContainer()->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $cache);
        $userId = (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [self::ALICE]);
        $started = (float) time();
        $window = new Window('account_export-'.$userId, 3600, 5, $started);
        $window->add(5, $started);
        (new CacheStorage($cache))->save($window);

        $this->jsonRequest('GET', '/api/account/export', null, $alice);
        self::assertResponseStatusCodeSame(429);
        $response = $this->client->getResponse();
        $retryAfter = (int) $response->headers->get('Retry-After');
        self::assertGreaterThanOrEqual(3500, $retryAfter);
        self::assertLessThanOrEqual(3600, $retryAfter);
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertStringNotContainsString(self::ALICE, (string) $response->getContent());

        // La clé est le compte : l'autre compte n'est pas touché.
        $this->export($bob);
    }
}
