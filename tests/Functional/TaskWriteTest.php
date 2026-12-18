<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Création, modification partielle et suppression (CA6 à CA8, CA14 à CA18).
 */
final class TaskWriteTest extends ApiTestCase
{
    private function userId(string $email): int
    {
        return (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]);
    }

    private function insertTask(string $email, string $title = 'Titre initial'): int
    {
        $this->connection()->insert('task', [
            'owner_id' => $this->userId($email),
            'title' => $title,
            'description' => 'Description initiale',
            'status' => 'en_cours',
            'priority' => 'haute',
            'due_date' => '2030-06-15',
        ]);

        return (int) $this->connection()->lastInsertId();
    }

    /** @return array<string, mixed>|false */
    private function row(int $id): array|false
    {
        return $this->connection()->fetchAssociative('SELECT * FROM task WHERE id = ?', [$id]);
    }

    private function taskCount(): int
    {
        return (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task');
    }

    private function assertProblem(int $status): void
    {
        self::assertResponseStatusCodeSame($status);
        self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
    }

    // ---- Création ----

    public function testCreateWithOnlyATitleUsesDefaultsAndBelongsToTheCaller(): void
    {
        $token = $this->createUserAndToken('alice@example.test');

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Acheter du pain'], $token);

        self::assertResponseStatusCodeSame(201);
        $data = $this->responseData();
        self::assertSame(['id', 'title', 'description', 'status', 'priority', 'dueDate', 'labels'], array_keys($data));
        self::assertSame(['Acheter du pain', null, 'a_faire', 'normale', null], [$data['title'], $data['description'], $data['status'], $data['priority'], $data['dueDate']]);
        $row = $this->row($data['id']);
        self::assertIsArray($row);
        self::assertSame($this->userId('alice@example.test'), (int) $row['owner_id']);

        $location = $this->client->getResponse()->headers->get('Location');
        self::assertSame('/api/tasks/'.$data['id'], $location);
        $this->jsonRequest('GET', (string) $location, null, $token);
        self::assertResponseStatusCodeSame(200);
        self::assertSame($data, $this->responseData());
    }

    public function testCreateWithAllFieldsAcceptsAPastDueDate(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('POST', '/api/tasks', [
            'title' => 'Complète',
            'description' => 'Texte',
            'status' => 'terminee',
            'priority' => 'basse',
            'dueDate' => '2001-02-03',
        ], $token);

        self::assertResponseStatusCodeSame(201);
        $data = $this->responseData();
        self::assertSame(['terminee', 'basse', '2001-02-03', 'Texte'], [$data['status'], $data['priority'], $data['dueDate'], $data['description']]);
        self::assertSame('2001-02-03', $this->row($data['id'])['due_date'] ?? null);
    }

    public function testCreateAcceptsBoundariesAndNulls(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('POST', '/api/tasks', [
            'title' => str_repeat('é', 120),
            'description' => str_repeat('d', 2000),
            'dueDate' => null,
        ], $token);
        self::assertResponseStatusCodeSame(201);

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'x', 'description' => null, 'dueDate' => '2028-02-29'], $token);
        self::assertResponseStatusCodeSame(201);
        self::assertSame('2028-02-29', $this->responseData()['dueDate']);
    }

    public function testCreateIgnoresUnknownFieldsAndCannotChooseTheOwner(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $bob = $this->userId('bob@example.test');

        $this->jsonRequest('POST', '/api/tasks', [
            'title' => 'Pas à Bob',
            'owner' => $bob,
            'owner_id' => $bob,
            'ownerId' => $bob,
            'id' => 1,
            'inconnu' => 'x',
        ], $token);

        self::assertResponseStatusCodeSame(201);
        $id = $this->responseData()['id'];
        self::assertNotSame(1, $id);
        self::assertSame($this->userId('alice@example.test'), (int) ($this->row($id)['owner_id'] ?? 0));
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task WHERE owner_id = ?', [$bob]));
    }

    /** @return iterable<string, array{array<string, mixed>, list<string>}> */
    public static function invalidCreations(): iterable
    {
        yield 'titre absent' => [[], ['title']];
        yield 'titre null' => [['title' => null], ['title']];
        yield 'titre vide' => [['title' => ''], ['title']];
        yield 'titre espaces' => [['title' => "  \t "], ['title']];
        yield 'titre espaces insécables' => [['title' => "\u{00a0}\u{00a0}"], ['title']];
        yield 'titre espace de largeur nulle' => [['title' => "\u{200b}"], ['title']];
        yield 'titre liant seul' => [['title' => "\u{200d}\u{feff}"], ['title']];
        yield 'titre caractère de contrôle' => [['title' => "\u{0000}\u{0007}"], ['title']];
        yield 'titre trop long' => [['title' => str_repeat('a', 121)], ['title']];
        yield 'titre trop long multi-octets' => [['title' => str_repeat('é', 121)], ['title']];
        yield 'titre nombre' => [['title' => 12], ['title']];
        yield 'titre tableau' => [['title' => ['a']], ['title']];
        yield 'description trop longue' => [['title' => 'a', 'description' => str_repeat('d', 2001)], ['description']];
        yield 'description nombre' => [['title' => 'a', 'description' => 5], ['description']];
        yield 'statut inconnu' => [['title' => 'a', 'status' => 'fini'], ['status']];
        yield 'statut null' => [['title' => 'a', 'status' => null], ['status']];
        yield 'statut tableau' => [['title' => 'a', 'status' => ['a_faire']], ['status']];
        yield 'statut nombre' => [['title' => 'a', 'status' => 1], ['status']];
        yield 'priorité inconnue' => [['title' => 'a', 'priority' => 'urgente'], ['priority']];
        yield 'priorité null' => [['title' => 'a', 'priority' => null], ['priority']];
        yield 'date inexistante' => [['title' => 'a', 'dueDate' => '2026-02-30'], ['dueDate']];
        yield 'date 29 février non bissextile' => [['title' => 'a', 'dueDate' => '2027-02-29'], ['dueDate']];
        yield 'mois 13' => [['title' => 'a', 'dueDate' => '2026-13-01'], ['dueDate']];
        yield 'date sans zéros' => [['title' => 'a', 'dueDate' => '2026-1-1'], ['dueDate']];
        yield 'date avec heure' => [['title' => 'a', 'dueDate' => '2026-01-01T10:00:00+01:00'], ['dueDate']];
        yield 'date avec saut de ligne' => [['title' => 'a', 'dueDate' => "2026-01-01\n"], ['dueDate']];
        yield 'date vide' => [['title' => 'a', 'dueDate' => ''], ['dueDate']];
        yield 'date nombre' => [['title' => 'a', 'dueDate' => 20260101], ['dueDate']];
        yield 'date année 0000' => [['title' => 'a', 'dueDate' => '0000-01-01'], ['dueDate']];
        yield 'tout faux' => [
            ['title' => '', 'description' => str_repeat('d', 2001), 'status' => 'x', 'priority' => 'y', 'dueDate' => '2026-02-30'],
            ['description', 'dueDate', 'priority', 'status', 'title'],
        ];
    }

    /**
     * @param array<string, mixed> $body
     * @param list<string>         $paths
     */
    #[DataProvider('invalidCreations')]
    public function testInvalidCreationGives422WithEveryFaultyFieldAndCreatesNothing(array $body, array $paths): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('POST', '/api/tasks', [] === $body ? '{}' : $body, $token);

        $this->assertProblem(422);
        self::assertSame($paths, $this->violationPaths());
        self::assertSame(0, $this->taskCount());
    }

    /** @return iterable<string, array{string, int}> */
    public static function unreadableBodies(): iterable
    {
        yield 'json cassé' => ['{"title": ', 400];
        yield 'corps vide' => ['', 400];
        yield 'liste' => ['[]', 400];
        yield 'chaîne' => ['"texte"', 400];
        yield 'null' => ['null', 400];
    }

    #[DataProvider('unreadableBodies')]
    public function testUnreadableBodiesGive400OnCreateAndUpdate(string $body, int $status): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $before = $this->row($id);

        $this->jsonRequest('POST', '/api/tasks', $body, $token);
        $this->assertProblem($status);
        $this->jsonRequest('PATCH', '/api/tasks/'.$id, $body, $token);
        $this->assertProblem($status);

        self::assertSame($before, $this->row($id));
        self::assertSame(1, $this->taskCount());
    }

    public function testNonJsonContentTypeGives415(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $before = $this->row($id);

        $this->jsonRequest('POST', '/api/tasks', '{"title":"a"}', $token, ['CONTENT_TYPE' => 'text/plain']);
        $this->assertProblem(415);
        $this->jsonRequest('PATCH', '/api/tasks/'.$id, '{"title":"a"}', $token, ['CONTENT_TYPE' => 'application/x-www-form-urlencoded']);
        $this->assertProblem(415);

        self::assertSame($before, $this->row($id));
        self::assertSame(1, $this->taskCount());
    }

    public function testComposedEmojiTitleAtTheLimitIsAcceptedAndOneMoreIsRefused(): void
    {
        $token = $this->createUserAndToken();
        $family = "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}";

        $this->jsonRequest('POST', '/api/tasks', ['title' => $family], $token);
        self::assertResponseStatusCodeSame(201);
        self::assertSame($family, $this->responseData()['title']);

        $limit = str_repeat("\u{1F600}", 120);
        $this->jsonRequest('POST', '/api/tasks', ['title' => $limit], $token);
        self::assertResponseStatusCodeSame(201);
        self::assertSame($limit, $this->responseData()['title']);
        self::assertSame($limit, $this->row((int) $this->responseData()['id'])['title'] ?? null);

        $this->jsonRequest('POST', '/api/tasks', ['title' => $limit."\u{1F600}"], $token);
        $this->assertProblem(422);
        self::assertSame(2, $this->taskCount());
    }

    public function testRareButValidUtf8TitlesNeverGive500(): void
    {
        $token = $this->createUserAndToken();

        foreach (["\u{10FFFF}x", "a\u{FFFE}", "\u{20000}", "a\u{0301}", "ﷺ"] as $title) {
            $this->jsonRequest('POST', '/api/tasks', ['title' => $title], $token);
            self::assertContains($this->client->getResponse()->getStatusCode(), [201, 422], bin2hex($title));
            $this->assertNotSame(500, $this->client->getResponse()->getStatusCode());
        }
    }

    public function testInvalidUtf8InPatchBodyGives400AndChangesNothing(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $before = $this->row($id);

        $this->jsonRequest('PATCH', '/api/tasks/'.$id, "{\"title\":\"abc\xff\xfe\"}", $token);

        $this->assertProblem(400);
        self::assertSame($before, $this->row($id));
    }
    // ---- Modification ----

    public function testPatchChangesOnlyTheGivenFields(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');

        $this->jsonRequest('PATCH', '/api/tasks/'.$id, ['status' => 'terminee'], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(
            ['id' => $id, 'title' => 'Titre initial', 'description' => 'Description initiale', 'status' => 'terminee', 'priority' => 'haute', 'dueDate' => '2030-06-15', 'labels' => []],
            $this->responseData(),
        );
        $row = $this->row($id);
        self::assertSame('terminee', $row['status'] ?? null);
        self::assertSame('2030-06-15', $row['due_date'] ?? null);
    }

    public function testPatchChangesSeveralFieldsAndNullClearsDescriptionAndDueDate(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');

        $this->jsonRequest('PATCH', '/api/tasks/'.$id, [
            'title' => 'Nouveau', 'priority' => 'basse', 'description' => null, 'dueDate' => null,
        ], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(
            ['id' => $id, 'title' => 'Nouveau', 'description' => null, 'status' => 'en_cours', 'priority' => 'basse', 'dueDate' => null, 'labels' => []],
            $this->responseData(),
        );
        $row = $this->row($id);
        self::assertIsArray($row);
        self::assertNull($row['description']);
        self::assertNull($row['due_date']);
    }

    public function testPatchWithEmptyObjectIsOkAndChangesNothing(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $before = $this->row($id);

        $this->jsonRequest('PATCH', '/api/tasks/'.$id, '{}', $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame('Titre initial', $this->responseData()['title']);
        self::assertSame($before, $this->row($id));
    }

    /**
     * @param array<string, mixed> $body
     * @param list<string>         $paths
     */
    #[DataProvider('invalidUpdates')]
    public function testInvalidPatchGives422AndLeavesTheRowUntouched(array $body, array $paths): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $before = $this->row($id);

        $this->jsonRequest('PATCH', '/api/tasks/'.$id, $body, $token);

        $this->assertProblem(422);
        self::assertSame($paths, $this->violationPaths());
        self::assertSame($before, $this->row($id));
    }

    /** @return iterable<string, array{array<string, mixed>, list<string>}> */
    public static function invalidUpdates(): iterable
    {
        yield 'titre vide' => [['title' => ''], ['title']];
        yield 'titre null' => [['title' => null], ['title']];
        yield 'titre espaces' => [['title' => '   '], ['title']];
        yield 'titre trop long' => [['title' => str_repeat('a', 121)], ['title']];
        yield 'description trop longue' => [['description' => str_repeat('d', 2001)], ['description']];
        yield 'statut inconnu' => [['status' => 'fini'], ['status']];
        yield 'statut null' => [['status' => null], ['status']];
        yield 'priorité null' => [['priority' => null], ['priority']];
        yield 'priorité inconnue' => [['priority' => 'urgente'], ['priority']];
        yield 'date inexistante' => [['dueDate' => '2026-02-30'], ['dueDate']];
        yield 'un champ valide et un faux' => [['title' => 'Valide', 'status' => 'fini'], ['status']];
        yield 'plusieurs faux' => [
            ['title' => '', 'status' => 'x', 'priority' => 'y', 'dueDate' => 'z', 'description' => 3],
            ['description', 'dueDate', 'priority', 'status', 'title'],
        ];
    }

    public function testPatchCannotChangeOwnerOrId(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $bob = $this->userId('bob@example.test');
        $id = $this->insertTask('alice@example.test');

        $this->jsonRequest('PATCH', '/api/tasks/'.$id, ['owner' => $bob, 'owner_id' => $bob, 'id' => 1, 'title' => 'Renommée'], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame($id, $this->responseData()['id']);
        $row = $this->row($id);
        self::assertSame($this->userId('alice@example.test'), (int) ($row['owner_id'] ?? 0));
        self::assertSame('Renommée', $row['title'] ?? null);
        self::assertSame(1, $this->taskCount());
        // Bob ne voit toujours rien.
        $bobToken = $this->createUserAndToken('bob2@example.test');
        $this->jsonRequest('GET', '/api/tasks/'.$id, null, $bobToken);
        self::assertResponseStatusCodeSame(404);
    }

    public function testPatchOnAnotherUsersOrMissingTaskGivesTheSame404AndChangesNothing(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $bobsTask = $this->insertTask('bob@example.test');
        $before = $this->row($bobsTask);

        $bodies = [];
        foreach ([(string) $bobsTask, '9999999', '0', '99999999999999999999999', '4294967296'] as $id) {
            $this->jsonRequest('PATCH', '/api/tasks/'.$id, ['title' => 'Piraté'], $token);
            $this->assertProblem(404);
            $bodies[] = (string) $this->client->getResponse()->getContent();
        }

        self::assertCount(1, array_unique($bodies));
        self::assertSame($before, $this->row($bobsTask));
        // Même réponse que la lecture.
        $this->jsonRequest('GET', '/api/tasks/'.$bobsTask, null, $token);
        self::assertSame($bodies[0], (string) $this->client->getResponse()->getContent());
    }

    // ---- Suppression ----

    public function testDeleteRemovesOwnTaskWith204AndNoBody(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $other = $this->insertTask('alice@example.test', 'Restante');

        $this->jsonRequest('DELETE', '/api/tasks/'.$id, null, $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame('', (string) $this->client->getResponse()->getContent());
        self::assertFalse($this->row($id));
        self::assertIsArray($this->row($other));

        $this->jsonRequest('GET', '/api/tasks/'.$id, null, $token);
        self::assertResponseStatusCodeSame(404);
        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertSame([$other], array_column($this->responseData()['items'], 'id'));
        $this->jsonRequest('DELETE', '/api/tasks/'.$id, null, $token);
        self::assertResponseStatusCodeSame(404);
    }

    public function testDeleteOnAnotherUsersOrMissingTaskGivesTheSame404AndDeletesNothing(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $bobsTask = $this->insertTask('bob@example.test');
        $before = $this->row($bobsTask);

        $bodies = [];
        foreach ([(string) $bobsTask, '9999999', '0', '99999999999999999999999'] as $id) {
            $this->jsonRequest('DELETE', '/api/tasks/'.$id, null, $token);
            $this->assertProblem(404);
            $bodies[] = (string) $this->client->getResponse()->getContent();
        }

        self::assertCount(1, array_unique($bodies));
        self::assertSame($before, $this->row($bobsTask));
    }

    // ---- Accès protégé ----

    public function testWriteRoutesRequireAValidTokenAndChangeNothing(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test');
        $before = $this->row($id);

        $calls = [
            ['POST', '/api/tasks', ['title' => 'x']],
            ['PATCH', '/api/tasks/'.$id, ['title' => 'x']],
            ['DELETE', '/api/tasks/'.$id, null],
            ['DELETE', '/api/tasks/9999999', null],
        ];
        $bodies = [];
        foreach ($calls as [$method, $uri, $body]) {
            $this->jsonRequest($method, $uri, $body);
            $this->assertProblem(401);
            $bodies[] = (string) $this->client->getResponse()->getContent();
        }
        self::assertCount(1, array_unique($bodies));

        $this->connection()->executeStatement('UPDATE access_token SET expires_at = ?', [time() - 1]);
        foreach ($calls as [$method, $uri, $body]) {
            $this->jsonRequest($method, $uri, $body, $token);
            $this->assertProblem(401);
        }

        self::assertSame($before, $this->row($id));
        self::assertSame(1, $this->taskCount());
    }
}
