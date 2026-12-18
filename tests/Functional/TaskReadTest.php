<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Liste et consultation (CA6, CA9 à CA13, CA19 à CA22).
 */
final class TaskReadTest extends ApiTestCase
{
    private function userId(string $email): int
    {
        return (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]);
    }

    private function insertTask(string $email, string $title, string $status = 'a_faire', ?string $dueDate = null): int
    {
        $this->connection()->insert('task', [
            'owner_id' => $this->userId($email),
            'title' => $title,
            'status' => $status,
            'priority' => 'normale',
            'due_date' => $dueDate,
        ]);

        return (int) $this->connection()->lastInsertId();
    }

    private function insertMany(string $email, int $count): void
    {
        for ($i = 1; $i <= $count; ++$i) {
            $this->insertTask($email, 'Tâche '.$i);
        }
    }

    /** @return list<string> titres des items de la dernière réponse */
    private function titles(): array
    {
        return array_map(static fn (array $item): string => $item['title'], $this->responseData()['items']);
    }

    public function testListReturnsOnlyOwnTasksNewestFirstWithExpectedShape(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $first = $this->insertTask('alice@example.test', 'première', 'a_faire', '2020-05-17');
        $this->insertTask('bob@example.test', 'celle de Bob');
        $this->insertTask('alice@example.test', 'seconde');

        $this->jsonRequest('GET', '/api/tasks', null, $token);

        self::assertResponseStatusCodeSame(200);
        $data = $this->responseData();
        self::assertSame(['items', 'page', 'perPage', 'total'], array_keys($data));
        self::assertSame([1, 20, 2], [$data['page'], $data['perPage'], $data['total']]);
        self::assertSame(['seconde', 'première'], $this->titles());
        self::assertSame(
            ['id', 'title', 'description', 'status', 'priority', 'dueDate', 'labels'],
            array_keys($data['items'][1]),
        );
        self::assertSame($first, $data['items'][1]['id']);
        self::assertNull($data['items'][1]['description']);
        self::assertSame('normale', $data['items'][1]['priority']);
        self::assertSame('2020-05-17', $data['items'][1]['dueDate']);
        self::assertNull($data['items'][0]['dueDate']);
        self::assertStringNotContainsString('bob', (string) $this->client->getResponse()->getContent());
        self::assertStringNotContainsString('owner', (string) $this->client->getResponse()->getContent());
    }

    public function testListIsEmptyNotAnErrorForUserWithoutTask(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $this->insertTask('bob@example.test', 'celle de Bob');

        $this->jsonRequest('GET', '/api/tasks', null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(['items' => [], 'page' => 1, 'perPage' => 20, 'total' => 0], $this->responseData());
    }

    public function testStatusFilterKeepsOnlyThatStatusAndCountsIt(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $this->insertTask('alice@example.test', 'a');
        $this->insertTask('alice@example.test', 'b', 'en_cours');
        $this->insertTask('alice@example.test', 'c', 'terminee');
        $this->insertTask('alice@example.test', 'd', 'en_cours');
        $this->insertTask('bob@example.test', 'e', 'en_cours');

        $this->jsonRequest('GET', '/api/tasks?status=en_cours', null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(['d', 'b'], $this->titles());
        self::assertSame(2, $this->responseData()['total']);
        foreach ($this->responseData()['items'] as $item) {
            self::assertSame('en_cours', $item['status']);
        }
    }

    /** @return iterable<string, array{string}> */
    public static function badStatuses(): iterable
    {
        yield 'inconnu' => ['status=inconnu'];
        yield 'vide' => ['status='];
        yield 'casse' => ['status=EN_COURS'];
        yield 'tableau' => ['status[]=en_cours'];
        yield 'tableau associatif' => ['status[a]=en_cours'];
    }

    #[DataProvider('badStatuses')]
    public function testInvalidStatusGives422(string $query): void
    {
        $token = $this->createUserAndToken();
        $this->insertTask('alice@example.test', 'a');

        $this->jsonRequest('GET', '/api/tasks?'.$query, null, $token);

        self::assertResponseStatusCodeSame(422);
        self::assertSame(['status'], $this->violationPaths());
        self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
    }

    public function testListIsPaginatedByTwenty(): void
    {
        $token = $this->createUserAndToken();
        $this->insertMany('alice@example.test', 21);

        $this->jsonRequest('GET', '/api/tasks', null, $token);
        $page1 = $this->responseData();
        $this->jsonRequest('GET', '/api/tasks?page=2', null, $token);
        $page2 = $this->responseData();

        self::assertCount(20, $page1['items']);
        self::assertSame('Tâche 21', $page1['items'][0]['title']);
        self::assertSame(1, $page1['page']);
        self::assertSame(21, $page1['total']);
        self::assertSame(['Tâche 1'], array_column($page2['items'], 'title'));
        self::assertSame(2, $page2['page']);
        self::assertSame(21, $page2['total']);
    }

    public function testPageBeyondTheEndGivesEmptyItemsAndRealTotal(): void
    {
        $token = $this->createUserAndToken();
        $this->insertMany('alice@example.test', 21);

        foreach (['3', '999999999'] as $page) {
            $this->jsonRequest('GET', '/api/tasks?page='.$page, null, $token);

            self::assertResponseStatusCodeSame(200);
            $data = $this->responseData();
            self::assertSame([], $data['items']);
            self::assertSame(21, $data['total']);
            self::assertSame((int) $page, $data['page']);
        }
    }

    public function testStatusFilterAndPageCombine(): void
    {
        $token = $this->createUserAndToken();
        $this->insertMany('alice@example.test', 3);
        for ($i = 0; $i < 21; ++$i) {
            $this->insertTask('alice@example.test', 'fait '.$i, 'terminee');
        }

        $this->jsonRequest('GET', '/api/tasks?status=terminee&page=2', null, $token);

        self::assertCount(1, $this->responseData()['items']);
        self::assertSame(21, $this->responseData()['total']);
    }

    /** @return iterable<string, array{string}> */
    public static function badPages(): iterable
    {
        yield 'zéro' => ['page=0'];
        yield 'négatif' => ['page=-1'];
        yield 'texte' => ['page=abc'];
        yield 'vide' => ['page='];
        yield 'tableau' => ['page[]=1'];
        yield 'tableau associatif' => ['page[a]=1'];
        yield 'décimal' => ['page=1.5'];
        yield 'zéro en tête' => ['page=01'];
        yield 'espace' => ['page=%201'];
        yield 'exposant' => ['page=1e2'];
        yield 'signe plus' => ['page=%2B1'];
        yield 'dix chiffres' => ['page=1000000000'];
        yield 'dépasse PHP_INT_MAX' => ['page=99999999999999999999'];
        yield 'PHP_INT_MAX' => ['page=9223372036854775807'];
    }

    #[DataProvider('badPages')]
    public function testInvalidPageGives422(string $query): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('GET', '/api/tasks?'.$query, null, $token);

        self::assertResponseStatusCodeSame(422);
        self::assertSame(['page'], $this->violationPaths());
    }

    public function testBothParametersInvalidGiveTwoViolations(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('GET', '/api/tasks?page=0&status=x', null, $token);

        self::assertResponseStatusCodeSame(422);
        self::assertSame(['page', 'status'], $this->violationPaths());
    }

    public function testShowReturnsAllFieldsOfOwnTask(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test', 'Ma tâche', 'en_cours', '2031-12-31');
        $this->connection()->executeStatement('UPDATE task SET description = ?, priority = ? WHERE id = ?', ['Détail', 'haute', $id]);

        $this->jsonRequest('GET', '/api/tasks/'.$id, null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(
            ['id' => $id, 'title' => 'Ma tâche', 'description' => 'Détail', 'status' => 'en_cours', 'priority' => 'haute', 'dueDate' => '2031-12-31', 'labels' => []],
            $this->responseData(),
        );
    }

    public function testOtherUsersTaskMissingTaskAndHugeIdsGiveTheSame404(): void
    {
        $token = $this->createUserAndToken('alice@example.test');
        $this->createUserAndToken('bob@example.test');
        $bobsTask = $this->insertTask('bob@example.test', 'secret de Bob');

        $bodies = [];
        foreach ([(string) $bobsTask, '9999999', '0', '4294967296', '9999999999', '99999999999', '99999999999999999999999', '9223372036854775808', 'abc', '-1', '1.5'] as $id) {
            $this->jsonRequest('GET', '/api/tasks/'.$id, null, $token);

            self::assertResponseStatusCodeSame(404, 'id '.$id);
            self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
            $bodies[$id] = (string) $this->client->getResponse()->getContent();
        }
        self::assertCount(1, array_unique($bodies));
        self::assertStringNotContainsString('secret', $bodies[(string) $bobsTask]);
        self::assertStringNotContainsString('Bob', $bodies[(string) $bobsTask]);
    }

    public function testAnotherUserCanReadItWithTheirOwnToken(): void
    {
        $this->createUserAndToken('alice@example.test');
        $bobToken = $this->createUserAndToken('bob@example.test');
        $id = $this->insertTask('bob@example.test', 'Celle de Bob');

        $this->jsonRequest('GET', '/api/tasks/'.$id, null, $bobToken);

        self::assertResponseStatusCodeSame(200);
    }

    public function testTaskRoutesRequireAValidToken(): void
    {
        $token = $this->createUserAndToken();
        $id = $this->insertTask('alice@example.test', 'a');

        $uris = ['/api/tasks', '/api/tasks?status=zzz', '/api/tasks/'.$id, '/api/tasks/9999999'];
        $unauthenticated = [];
        foreach ($uris as $uri) {
            $this->jsonRequest('GET', $uri);
            self::assertResponseStatusCodeSame(401, $uri);
            self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
            $unauthenticated[] = (string) $this->client->getResponse()->getContent();
            self::assertStringNotContainsString('"a"', end($unauthenticated));
        }
        self::assertCount(1, array_unique($unauthenticated));

        $this->connection()->executeStatement('UPDATE access_token SET expires_at = ?', [time() - 1]);
        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertResponseStatusCodeSame(401);
        $this->jsonRequest('GET', '/api/tasks/'.$id, null, $token);
        self::assertResponseStatusCodeSame(401);
    }
}
