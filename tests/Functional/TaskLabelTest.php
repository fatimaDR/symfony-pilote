<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Dto\TaskInput;
use App\Entity\Label;
use App\Entity\Task;
use App\Entity\User;
use App\Exception\UnknownLabelException;
use App\Repository\LabelRepository;
use App\Repository\UserRepository;
use App\Service\TaskManager;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\Persistence\ManagerRegistry;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Étiquettes des tâches : attacher et détacher (CA147 à CA154, CA156), filtre ET de la liste
 * (CA157 à CA163), isolement (CA164, CA166). Les essais 4 et 6 de l'ADR 006 passent ici.
 */
final class TaskLabelTest extends ApiTestCase
{
    private const ALICE = 'alice@example.test';
    private const BOB = 'bob@example.test';

    private function userId(string $email): int
    {
        return (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]);
    }

    /** Étiquette insérée en SQL ; la clé est le nom en minuscules (noms de test sans accent). */
    private function label(string $email, string $name): int
    {
        $this->connection()->insert('label', ['owner_id' => $this->userId($email), 'name' => $name, 'name_key' => mb_strtolower($name)]);

        return (int) $this->connection()->lastInsertId();
    }

    /** @param list<int> $labelIds */
    private function task(string $email, string $title = 'Tâche', string $status = 'a_faire', array $labelIds = []): int
    {
        $this->connection()->insert('task', ['owner_id' => $this->userId($email), 'title' => $title, 'status' => $status, 'priority' => 'normale']);
        $id = (int) $this->connection()->lastInsertId();
        foreach ($labelIds as $labelId) {
            $this->connection()->insert('task_label', ['task_id' => $id, 'label_id' => $labelId]);
        }

        return $id;
    }

    /** @return list<int> identifiants triés des étiquettes liées en base */
    private function linked(int $taskId): array
    {
        $ids = array_map('intval', $this->connection()->fetchFirstColumn('SELECT label_id FROM task_label WHERE task_id = ? ORDER BY label_id', [$taskId]));

        return $ids;
    }

    private function taskTotal(): int
    {
        return (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task');
    }

    private function content(): string
    {
        return (string) $this->client->getResponse()->getContent();
    }

    /** @return list<string> */
    private function labelNames(mixed $task): array
    {
        self::assertIsArray($task);

        return array_map(static fn (array $l): string => $l['name'], $task['labels']);
    }

    /** @return list<int> identifiants des tâches de la liste */
    private function listedIds(): array
    {
        return array_map(static fn (array $t): int => $t['id'], $this->responseData()['items']);
    }

    // ---- Attacher et détacher ----

    public function testCreateWithLabelIdsListsThemAlphabeticallyInEveryResponse(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $zebre = $this->label(self::ALICE, 'zèbre-test');
        $maison = $this->label(self::ALICE, 'maison');
        $travail = $this->label(self::ALICE, 'travail');

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Avec étiquettes', 'labelIds' => [$zebre, $travail, $maison]], $token);

        self::assertResponseStatusCodeSame(201);
        $data = $this->responseData();
        self::assertSame(['maison', 'travail', 'zèbre-test'], $this->labelNames($data));
        self::assertSame([['id' => $maison, 'name' => 'maison'], ['id' => $travail, 'name' => 'travail'], ['id' => $zebre, 'name' => 'zèbre-test']], $data['labels']);
        $ids = [$maison, $travail, $zebre];
        sort($ids);
        self::assertSame($ids, $this->linked($data['id']));

        $this->jsonRequest('GET', '/api/tasks/'.$data['id'], null, $token);
        self::assertSame($data, $this->responseData());
        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertSame([$data], $this->responseData()['items']);
        $this->jsonRequest('PATCH', '/api/tasks/'.$data['id'], ['title' => 'Renommée'], $token);
        self::assertSame($data['labels'], $this->responseData()['labels']);
    }

    public function testEveryTaskResponseCarriesAnEmptyLabelsListWithoutLabel(): void
    {
        $token = $this->createUserAndToken(self::ALICE);

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Nue'], $token);
        self::assertSame([], $this->responseData()['labels']);
        $id = $this->responseData()['id'];
        $this->jsonRequest('GET', '/api/tasks/'.$id, null, $token);
        self::assertSame([], $this->responseData()['labels']);
        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertSame([], $this->responseData()['items'][0]['labels']);
        $this->jsonRequest('PATCH', '/api/tasks/'.$id, ['status' => 'en_cours'], $token);
        self::assertSame([], $this->responseData()['labels']);
    }

    public function testUpdateReplacesTheWholeSetExactly(): void
    {
        // Essai 6 : {A, B} remplacé par {B, C} donne exactement {B, C}.
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $b = $this->label(self::ALICE, 'b');
        $c = $this->label(self::ALICE, 'c');
        $task = $this->task(self::ALICE, 'Cible', 'a_faire', [$a, $b]);

        $this->jsonRequest('PATCH', '/api/tasks/'.$task, ['labelIds' => [$b, $c]], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(['b', 'c'], $this->labelNames($this->responseData()));
        self::assertSame([$b, $c], $this->linked($task));
    }

    public function testUpdateWithoutLabelIdsLeavesLabelsUntouchedButChangesOtherFields(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $task = $this->task(self::ALICE, 'Cible', 'a_faire', [$a]);

        $this->jsonRequest('PATCH', '/api/tasks/'.$task, ['title' => 'Nouveau titre'], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame('Nouveau titre', $this->responseData()['title']);
        self::assertSame(['a'], $this->labelNames($this->responseData()));
        self::assertSame([$a], $this->linked($task));
    }

    public function testEmptyLabelIdsDetachesEverythingAndKeepsTheLabels(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $b = $this->label(self::ALICE, 'b');
        $task = $this->task(self::ALICE, 'Cible', 'a_faire', [$a, $b]);

        $this->jsonRequest('PATCH', '/api/tasks/'.$task, ['labelIds' => []], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame([], $this->responseData()['labels']);
        self::assertSame([], $this->linked($task));
        self::assertSame(2, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM label'));
        self::assertSame(1, $this->taskTotal());
    }

    public function testDuplicateIdsAreAttachedOnce(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Doublons', 'labelIds' => [$a, $a, $a]], $token);

        self::assertResponseStatusCodeSame(201);
        self::assertSame(['a'], $this->labelNames($this->responseData()));
        self::assertSame([$a], $this->linked($this->responseData()['id']));
    }

    public function testTenDistinctLabelsAreAcceptedEvenWithDuplicatesBeyondTen(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $ids = [];
        for ($i = 1; $i <= 10; ++$i) {
            $ids[] = $this->label(self::ALICE, 'e'.$i);
        }

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Dix', 'labelIds' => [...$ids, $ids[0], $ids[1]]], $token);

        self::assertResponseStatusCodeSame(201);
        self::assertCount(10, $this->responseData()['labels']);
    }

    public function testElevenDistinctLabelsAreRefusedAndNothingIsWritten(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $ids = [];
        for ($i = 1; $i <= 11; ++$i) {
            $ids[] = $this->label(self::ALICE, 'e'.$i);
        }
        $task = $this->task(self::ALICE, 'Intacte', 'a_faire', [$ids[0]]);

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Onze', 'labelIds' => $ids], $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['labelIds'], $this->violationPaths());
        self::assertSame(1, $this->taskTotal());

        $this->jsonRequest('PATCH', '/api/tasks/'.$task, ['title' => 'Modifiée', 'status' => 'terminee', 'labelIds' => $ids], $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['labelIds'], $this->violationPaths());
        self::assertSame(['Intacte', 'a_faire'], [$this->connection()->fetchOne('SELECT title FROM task WHERE id = ?', [$task]), $this->connection()->fetchOne('SELECT status FROM task WHERE id = ?', [$task])]);
        self::assertSame([$ids[0]], $this->linked($task));
    }

    /** @return iterable<string, array{mixed}> */
    public static function malformedLabelIds(): iterable
    {
        yield 'texte' => ['abc'];
        yield 'null' => [null];
        yield 'nombre seul' => [3];
        yield 'objet' => [['a' => 1]];
        yield 'identifiant texte' => [['1']];
        yield 'identifiant null' => [[null]];
        yield 'décimal' => [[1.5]];
        yield 'booléen' => [[true]];
        yield 'zéro' => [[0]];
        yield 'négatif' => [[-1]];
        yield 'liste imbriquée' => [[[1]]];
    }

    #[DataProvider('malformedLabelIds')]
    public function testMalformedLabelIdsAreRefusedWithoutWriting(mixed $labelIds): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $task = $this->task(self::ALICE, 'Intacte', 'a_faire', [$a]);

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Refusée', 'labelIds' => $labelIds], $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['labelIds'], $this->violationPaths());

        $this->jsonRequest('PATCH', '/api/tasks/'.$task, ['title' => 'Refusée', 'labelIds' => $labelIds], $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['labelIds'], $this->violationPaths());

        self::assertSame(1, $this->taskTotal());
        self::assertSame('Intacte', $this->connection()->fetchOne('SELECT title FROM task WHERE id = ?', [$task]));
        self::assertSame([$a], $this->linked($task));
    }

    public function testUnknownDeletedAndForeignLabelsGiveTheSameResponseAndWriteNothing(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $this->createUserAndToken(self::BOB);
        $mine = $this->label(self::ALICE, 'mienne');
        $foreign = $this->label(self::BOB, 'secrète-de-bob');
        $deleted = $this->label(self::ALICE, 'supprimée');
        $this->connection()->executeStatement('DELETE FROM label WHERE id = ?', [$deleted]);
        $task = $this->task(self::ALICE, 'Intacte', 'a_faire', [$mine]);

        $bodies = [];
        foreach ([999999, $foreign, $deleted, [$mine, $foreign]] as $case) {
            $ids = \is_array($case) ? $case : [$case];
            $this->jsonRequest('POST', '/api/tasks', ['title' => 'Refusée', 'labelIds' => $ids], $token);
            self::assertResponseStatusCodeSame(422);
            self::assertSame(['labelIds'], $this->violationPaths());
            $bodies[] = $this->content();
            self::assertSame(1, $this->taskTotal());

            $this->jsonRequest('PATCH', '/api/tasks/'.$task, ['title' => 'Refusée', 'labelIds' => $ids], $token);
            self::assertResponseStatusCodeSame(422);
            self::assertSame(['labelIds'], $this->violationPaths());
            $bodies[] = $this->content();
            self::assertSame('Intacte', $this->connection()->fetchOne('SELECT title FROM task WHERE id = ?', [$task]));
            self::assertSame([$mine], $this->linked($task));
        }
        self::assertCount(1, array_unique($bodies));
        self::assertStringNotContainsString('secrète-de-bob', $bodies[0]);
        self::assertStringNotContainsString((string) $foreign, $bodies[0]);
    }

    public function testForeignLabelIsNeverAttachedByAnotherAccount(): void
    {
        $this->createUserAndToken(self::ALICE);
        $bob = $this->createUserAndToken(self::BOB);
        $aliceLabel = $this->label(self::ALICE, 'privée');

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Tentative', 'labelIds' => [$aliceLabel]], $bob);

        self::assertResponseStatusCodeSame(422);
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label'));
    }

    public function testTaskDeletionKeepsTheLabelsAndLowersTheTaskCount(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $task = $this->task(self::ALICE, 'Une', 'a_faire', [$a]);
        $this->task(self::ALICE, 'Deux', 'a_faire', [$a]);

        $this->jsonRequest('DELETE', '/api/tasks/'.$task, null, $token);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('GET', '/api/labels', null, $token);
        self::assertSame(1, $this->responseData()['items'][0]['taskCount']);
    }

    /**
     * Simule la fenêtre de concurrence : le dépôt renvoie une étiquette que la base n'a plus.
     *
     * @return array{TaskManager, User, int} le gestionnaire, le compte et l'identifiant d'une tâche existante
     */
    private function managerWithDeletedLabel(): array
    {
        $this->createUserAndToken(self::ALICE);
        $container = static::getContainer();
        $em = $container->get(EntityManagerInterface::class);
        $owner = $em->getRepository(User::class)->findOneBy(['email' => self::ALICE]);
        self::assertInstanceOf(User::class, $owner);
        $ghost = new Label($owner, 'fantôme', 'fantome');
        $em->persist($ghost);
        $em->flush();
        $this->connection()->executeStatement('DELETE FROM label WHERE id = ?', [$ghost->getId()]);
        $task = $this->task(self::ALICE, 'Intacte');

        $registry = $container->get(ManagerRegistry::class);
        $stub = new class($registry, $ghost) extends LabelRepository {
            public function __construct(ManagerRegistry $registry, private readonly Label $ghost)
            {
                parent::__construct($registry);
            }

            public function findOwnedByIds(User $owner, array $ids): array
            {
                return [$this->ghost];
            }
        };

        return [new TaskManager($em, $registry, $stub, $container->get(UserRepository::class)), $owner, $task];
    }

    public function testLabelDeletedBetweenCheckAndWriteOnUpdateGivesUnknownLabelAndChangesNothing(): void
    {
        [$manager, , $taskId] = $this->managerWithDeletedLabel();
        $existing = static::getContainer()->get(EntityManagerInterface::class)->find(Task::class, $taskId);
        self::assertInstanceOf(Task::class, $existing);

        $this->expectException(UnknownLabelException::class);
        try {
            $manager->update($existing, new TaskInput('Modifiée', null, 'a_faire', 'normale', null, [999], true));
        } finally {
            self::assertSame('Intacte', $this->connection()->fetchOne('SELECT title FROM task WHERE id = ?', [$taskId]));
            self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label'));
        }
    }

    public function testLabelDeletedBetweenCheckAndWriteOnCreateGivesUnknownLabelAndCreatesNothing(): void
    {
        [$manager, $owner] = $this->managerWithDeletedLabel();

        $this->expectException(UnknownLabelException::class);
        try {
            $manager->create($owner, new TaskInput('Créée', null, 'a_faire', 'normale', null, [999], true));
        } finally {
            self::assertSame(1, $this->taskTotal());
            self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label'));
        }
    }

    /** @return iterable<string, array{TaskInput}> */
    public static function creationInputs(): iterable
    {
        yield 'sans labelIds' => [new TaskInput('Créée', null, 'a_faire', 'normale', null, null, false)];
        yield 'avec labelIds' => [new TaskInput('Créée', null, 'a_faire', 'normale', null, [999], true)];
    }

    #[DataProvider('creationInputs')]
    public function testCreateForAnAccountDeletedDuringTheRequestGivesAccountNoLongerExistsAndWritesNothing(TaskInput $input): void
    {
        [$manager, $owner] = $this->managerWithDeletedLabel();
        $this->connection()->executeStatement('DELETE FROM app_user WHERE id = ?', [$owner->getId()]);

        try {
            $manager->create($owner, $input);
            self::fail('AccountNoLongerExistsException attendue.');
        } catch (\App\Exception\AccountNoLongerExistsException) {
            self::assertSame(0, $this->taskTotal());
        }
    }

    private function standard401(): array
    {
        $this->jsonRequest('GET', '/api/tasks', null, 'jeton-inconnu');
        self::assertResponseStatusCodeSame(401);
        $response = $this->client->getResponse();

        return [$response->getContent(), $response->headers->get('WWW-Authenticate'), $response->headers->get('Cache-Control'), $response->headers->get('Content-Type')];
    }

    #[DataProvider('creationInputs')]
    public function testHttpCreateForAnAccountDeletedDuringTheRequestGivesTheStandard401(TaskInput $input): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $expected = $this->standard401();
        $this->client->disableReboot();
        $container = static::getContainer();

        $users = new class($container->get(ManagerRegistry::class)) extends UserRepository {
            public function lockForUpdate(int $id): bool
            {
                return false;
            }
        };
        $container->set(TaskManager::class, new TaskManager(
            $container->get(EntityManagerInterface::class),
            $container->get(ManagerRegistry::class),
            $container->get(LabelRepository::class),
            $users,
        ));

        $body = ['title' => 'Créée'] + ($input->labelIdsProvided ? ['labelIds' => [$this->label(self::ALICE, 'Travail')]] : []);
        $this->jsonRequest('POST', '/api/tasks', $body, $token);

        self::assertResponseStatusCodeSame(401);
        $response = $this->client->getResponse();
        self::assertSame($expected, [$response->getContent(), $response->headers->get('WWW-Authenticate'), $response->headers->get('Cache-Control'), $response->headers->get('Content-Type')]);
        self::assertSame(0, $this->taskTotal());
    }

    public function testHttpUpdateOfATaskDeletedDuringTheRequestGivesTheSame404AsAMissingTask(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $labelId = $this->label(self::ALICE, 'Travail');
        $taskId = $this->task(self::ALICE, 'Disparue');
        $this->jsonRequest('PATCH', '/api/tasks/999999', ['title' => 'X', 'labelIds' => [$labelId]], $token);
        self::assertResponseStatusCodeSame(404);
        $expected = (string) $this->client->getResponse()->getContent();
        $expectedType = $this->client->getResponse()->headers->get('Content-Type');

        // Conteneur neuf : le service ne doit pas avoir servi à la requête précédente.
        $this->client->getKernel()->shutdown();
        $this->client->getKernel()->boot();
        $this->client->disableReboot();
        $container = static::getContainer();
        $connection = $this->connection();
        $labels = new class($container->get(ManagerRegistry::class), $connection, $taskId) extends LabelRepository {
            public function __construct(ManagerRegistry $registry, private readonly \Doctrine\DBAL\Connection $connection, private readonly int $taskId)
            {
                parent::__construct($registry);
            }

            /** La tâche disparaît entre la lecture du contrôleur et le verrou. */
            public function findOwnedByIds(User $owner, array $ids): array
            {
                $found = parent::findOwnedByIds($owner, $ids);
                $this->connection->executeStatement('DELETE FROM task WHERE id = ?', [$this->taskId]);

                return $found;
            }
        };
        $container->set(TaskManager::class, new TaskManager(
            $container->get(EntityManagerInterface::class),
            $container->get(ManagerRegistry::class),
            $labels,
            $container->get(UserRepository::class),
        ));

        $this->jsonRequest('PATCH', '/api/tasks/'.$taskId, ['title' => 'X', 'labelIds' => [$labelId]], $token);

        self::assertResponseStatusCodeSame(404);
        self::assertSame($expected, (string) $this->client->getResponse()->getContent());
        self::assertSame($expectedType, $this->client->getResponse()->headers->get('Content-Type'));
    }

    public function testUpdateOfATaskDeletedDuringTheRequestIsNotFoundAndNotUnknownLabel(): void
    {
        $this->createUserAndToken(self::ALICE);
        $labelId = $this->label(self::ALICE, 'Travail');
        $taskId = $this->task(self::ALICE, 'Disparue');
        $container = static::getContainer();
        $em = $container->get(EntityManagerInterface::class);
        $task = $em->find(Task::class, $taskId);
        self::assertInstanceOf(Task::class, $task);
        $this->connection()->executeStatement('DELETE FROM task WHERE id = ?', [$taskId]);

        $this->expectException(\App\Exception\TaskNoLongerExistsException::class);
        $container->get(TaskManager::class)->update($task, new TaskInput('Modifiée', null, 'a_faire', 'normale', null, [$labelId], true));
    }

    public function testUpdateRetriesOnceAfterADeadlockAndReturnsTheReloadedTask(): void
    {
        $this->createUserAndToken(self::ALICE);
        $labelId = $this->label(self::ALICE, 'Travail');
        $taskId = $this->task(self::ALICE, 'Avant');
        $container = static::getContainer();
        $em = $container->get(EntityManagerInterface::class);
        $task = $em->find(Task::class, $taskId);
        self::assertInstanceOf(Task::class, $task);

        $em->getEventManager()->addEventListener(\Doctrine\ORM\Events::preFlush, new class {
            private bool $thrown = false;

            public function preFlush(): void
            {
                if ($this->thrown) {
                    return;
                }
                $this->thrown = true;

                throw new \Doctrine\DBAL\Exception\DeadlockException(
                    new class('1213') extends \Exception implements \Doctrine\DBAL\Driver\Exception {
                        public function getSQLState(): ?string
                        {
                            return '40001';
                        }
                    },
                    null,
                );
            }
        });

        $result = $container->get(TaskManager::class)->update($task, new TaskInput('Après', null, 'a_faire', 'normale', null, [$labelId], true));

        self::assertSame('Après', $this->connection()->fetchOne('SELECT title FROM task WHERE id = ?', [$taskId]));
        self::assertSame([$labelId], $this->linked($taskId));
        self::assertSame($taskId, $result->getId());
        self::assertSame('Après', $result->getTitle());
    }

    // ---- Filtre de la liste ----

    public function testSingleLabelFilterKeepsOnlyTasksCarryingItAndTotalFollows(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $travail = $this->label(self::ALICE, 'travail');
        $maison = $this->label(self::ALICE, 'maison');
        $t1 = $this->task(self::ALICE, 'T1', 'a_faire', [$travail]);
        $this->task(self::ALICE, 'M1', 'a_faire', [$maison]);
        $t2 = $this->task(self::ALICE, 'T2', 'a_faire', [$travail, $maison]);
        $this->task(self::ALICE, 'Nue');

        $this->jsonRequest('GET', '/api/tasks?label='.$travail, null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame([$t2, $t1], $this->listedIds());
        self::assertSame(2, $this->responseData()['total']);
        self::assertSame(['maison', 'travail'], $this->labelNames($this->responseData()['items'][0]));
    }

    public function testRepeatedLabelParameterIsReadInFullAndMeansAnd(): void
    {
        // Essai 4 par KernelBrowser : label=1&label=2 arrive en entier, avec ET.
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $b = $this->label(self::ALICE, 'b');
        $c = $this->label(self::ALICE, 'c');
        $this->task(self::ALICE, 'Seulement a', 'a_faire', [$a]);
        $this->task(self::ALICE, 'Seulement b', 'a_faire', [$b]);
        $both = $this->task(self::ALICE, 'a et b', 'a_faire', [$a, $b, $c]);

        $this->jsonRequest('GET', "/api/tasks?label=$a&label=$b", null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame([$both], $this->listedIds());
        self::assertSame(1, $this->responseData()['total']);
        $this->assertQueryStringIsReadInFull("label=$a&label=$b");
    }

    private function assertQueryStringIsReadInFull(string $query): void
    {
        $request = $this->client->getRequest();
        self::assertSame($query, $request->server->getString('QUERY_STRING'));
        $parsed = \Symfony\Component\HttpFoundation\HeaderUtils::parseQuery($request->server->getString('QUERY_STRING'), true);
        self::assertCount(2, $parsed['label']);
    }

    public function testRepeatingTheSameIdentifierEqualsGivingItOnce(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $task = $this->task(self::ALICE, 'T', 'a_faire', [$a]);
        $this->task(self::ALICE, 'Autre');

        $this->jsonRequest('GET', "/api/tasks?label=$a&label=$a&label=$a", null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame([$task], $this->listedIds());
    }

    public function testLabelFilterCombinesWithStatusAndPaginationAndTaskAppearsOnce(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $b = $this->label(self::ALICE, 'b');
        for ($i = 1; $i <= 25; ++$i) {
            $this->task(self::ALICE, 'Faite '.$i, 'terminee', [$a, $b]);
        }
        $this->task(self::ALICE, 'À faire', 'a_faire', [$a, $b]);
        $this->task(self::ALICE, 'Sans b', 'terminee', [$a]);

        $this->jsonRequest('GET', "/api/tasks?label=$a&label=$b&status=terminee&page=2", null, $token);
        self::assertResponseStatusCodeSame(200);
        $page2 = $this->responseData();
        self::assertSame([2, 20, 25], [$page2['page'], $page2['perPage'], $page2['total']]);
        self::assertCount(5, $page2['items']);

        $this->jsonRequest('GET', "/api/tasks?label=$a&label=$b&status=terminee", null, $token);
        $page1 = $this->responseData();
        self::assertCount(20, $page1['items']);
        $all = array_merge($this->listedIds(), $page2['items'] ? array_column($page2['items'], 'id') : []);
        self::assertCount(25, array_unique($all));
        $sorted = $all;
        rsort($sorted);
        self::assertSame($sorted, $all);

        $this->jsonRequest('GET', "/api/tasks?label=$a&label=$b&status=terminee&page=3", null, $token);
        self::assertSame([[], 25], [$this->responseData()['items'], $this->responseData()['total']]);
    }

    public function testFilteringOnAnUnusedOwnLabelGivesAnEmptyPage(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $unused = $this->label(self::ALICE, 'inutilisée');
        $this->task(self::ALICE, 'T');

        $this->jsonRequest('GET', '/api/tasks?label='.$unused, null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame([[], 0], [$this->responseData()['items'], $this->responseData()['total']]);
    }

    public function testListWithoutLabelParameterIsUnchanged(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $a = $this->label(self::ALICE, 'a');
        $this->task(self::ALICE, 'Étiquetée', 'a_faire', [$a]);
        $this->task(self::ALICE, 'Nue');

        $this->jsonRequest('GET', '/api/tasks', null, $token);

        self::assertSame(2, $this->responseData()['total']);
        self::assertCount(2, $this->responseData()['items']);
    }

    /** @return iterable<string, array{string}> */
    public static function invalidLabelFilters(): iterable
    {
        yield 'vide' => ['label='];
        yield 'sans valeur' => ['label'];
        yield 'texte' => ['label=abc'];
        yield 'décimal' => ['label=1.5'];
        yield 'zéro' => ['label=0'];
        yield 'négatif' => ['label=-1'];
        yield 'trop long' => ['label=12345678901'];
        yield 'inexistante' => ['label=999999'];
        yield 'crochets' => ['label[]=1'];
        yield 'crochets puis simple' => ['label[]=1&label=2'];
        yield 'simple puis crochets' => ['label=1&label[]=2'];
        yield 'une valeur vide parmi d\'autres' => ['label=1&label='];
    }

    #[DataProvider('invalidLabelFilters')]
    public function testInvalidLabelFiltersAreRefusedWithTheSameResponse(string $query): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $this->createUserAndToken(self::BOB);
        $foreign = $this->label(self::BOB, 'secrète');
        $this->task(self::ALICE, 'T');

        $this->jsonRequest('GET', '/api/tasks?'.$query, null, $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['label'], $this->violationPaths());
        $body = $this->content();

        $this->jsonRequest('GET', '/api/tasks?label='.$foreign, null, $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame($body, $this->content(), 'Une étiquette d\'autrui doit donner la même réponse que toute valeur invalide.');
        self::assertStringNotContainsString('secrète', $body);
    }

    public function testMoreThanFiveDistinctLabelsAreRefusedButFiveWithDuplicatesAreAccepted(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $ids = [];
        for ($i = 1; $i <= 6; ++$i) {
            $ids[] = $this->label(self::ALICE, 'l'.$i);
        }

        $this->jsonRequest('GET', '/api/tasks?'.implode('&', array_map(static fn (int $i): string => 'label='.$i, $ids)), null, $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['label'], $this->violationPaths());

        $five = array_slice($ids, 0, 5);
        $this->jsonRequest('GET', '/api/tasks?'.implode('&', array_map(static fn (int $i): string => 'label='.$i, [...$five, $five[0]])), null, $token);
        self::assertResponseStatusCodeSame(200);
    }

    public function testMoreThanFiftyRawLabelValuesAreRefusedAtOnceEvenIfMalformed(): void
    {
        $token = $this->createUserAndToken(self::ALICE);

        $this->jsonRequest('GET', '/api/tasks?'.implode('&', array_fill(0, 51, 'label=abc')), null, $token);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(['label'], $this->violationPaths());
        self::assertSame('Le filtre accepte 5 étiquettes au plus.', $this->responseData()['violations'][0]['title']);
    }

    public function testOneForeignLabelAmongOwnOnesRefusesTheWholeFilter(): void
    {
        $token = $this->createUserAndToken(self::ALICE);
        $this->createUserAndToken(self::BOB);
        $mine = $this->label(self::ALICE, 'a');
        $foreign = $this->label(self::BOB, 'b');
        $this->task(self::ALICE, 'T', 'a_faire', [$mine]);

        $this->jsonRequest('GET', "/api/tasks?label=$mine&label=$foreign", null, $token);

        self::assertResponseStatusCodeSame(422);
    }

    public function testLabelParameterWithoutTokenGives401BeforeAnyOtherError(): void
    {
        $this->jsonRequest('GET', '/api/tasks?label=abc');
        self::assertResponseStatusCodeSame(401);

        $this->jsonRequest('POST', '/api/tasks', ['title' => 'x', 'labelIds' => 'abc']);
        self::assertResponseStatusCodeSame(401);
    }

    public function testNoLabelOfAnotherAccountAppearsAnywhere(): void
    {
        $alice = $this->createUserAndToken(self::ALICE);
        $this->createUserAndToken(self::BOB);
        $bobLabel = $this->label(self::BOB, 'secrète-de-bob');
        $this->task(self::BOB, 'Tâche de Bob', 'a_faire', [$bobLabel]);
        $mine = $this->task(self::ALICE, 'La mienne');

        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        self::assertStringNotContainsString('secrète-de-bob', $this->content());
        $this->jsonRequest('GET', '/api/tasks/'.$mine, null, $alice);
        self::assertSame([], $this->responseData()['labels']);
        $this->jsonRequest('GET', '/api/labels', null, $alice);
        self::assertSame([], $this->responseData()['items']);
    }
}
