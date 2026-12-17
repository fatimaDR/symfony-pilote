<?php

declare(strict_types=1);

namespace App\Tests\Functional;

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

        self::assertSame(['exportedAt', 'account', 'tasks'], array_keys($data));
        self::assertSame(['email' => self::ALICE], $data['account']);
        self::assertCount(25, $data['tasks']);
        self::assertSame('Tâche 25 <b>gras</b>', $data['tasks'][0]['title']);
        self::assertSame('Tâche 01 <b>gras</b>', $data['tasks'][24]['title']);
        $ids = array_column($data['tasks'], 'id');
        $sorted = $ids;
        rsort($sorted);
        self::assertSame($sorted, $ids);
        self::assertSame(['id', 'title', 'description', 'status', 'priority', 'dueDate'], array_keys($data['tasks'][0]));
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

    public function testAccountWithoutTaskGetsAnEmptyList(): void
    {
        $token = $this->createUserAndToken(self::ALICE, self::PASSWORD);

        $this->export($token);

        self::assertStringContainsString('"tasks": []', (string) $this->client->getResponse()->getContent());
        self::assertSame([], $this->responseData()['tasks']);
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

        foreach ([null, 'jeton-invente', ''] as $bad) {
            $this->jsonRequest('GET', '/api/account/export', null, $bad);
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
        $response = $this->client->getResponse();
        $retryAfter = (int) $response->headers->get('Retry-After');
        self::assertGreaterThan(0, $retryAfter);
        self::assertLessThanOrEqual(3601, $retryAfter); // 1 h, plus l'arrondi à la seconde de max(1, ...)
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertStringNotContainsString(self::ALICE, (string) $response->getContent());

        // La clé est le compte : l'autre compte n'est pas touché.
        $this->export($bob);
    }
}
