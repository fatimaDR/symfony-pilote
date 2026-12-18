<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\AccessToken;
use App\Entity\Label;
use App\Entity\Task;
use App\Entity\User;
use App\Enum\TaskStatus;
use App\Repository\AccessTokenRepository;
use App\Repository\TaskRepository;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * Repositories testés sur la vraie base MySQL de test (CA9, CA11, CA13, CA19).
 */
final class TaskRepositoryTest extends KernelTestCase
{
    private EntityManagerInterface $em;
    private Connection $connection;
    private TaskRepository $tasks;
    private AccessTokenRepository $tokens;

    protected function setUp(): void
    {
        self::bootKernel();
        $container = self::getContainer();
        $this->em = $container->get(EntityManagerInterface::class);
        $this->connection = $container->get(Connection::class);
        $this->tasks = $container->get(TaskRepository::class);
        $this->tokens = $container->get(AccessTokenRepository::class);

        // La cascade ON DELETE vide task et access_token.
        $this->connection->executeStatement('DELETE FROM app_user WHERE id > 0');
        $this->em->clear();
    }

    private function createUser(string $email): User
    {
        $user = new User($email, 'hash-factice');
        $this->em->persist($user);
        $this->em->flush();

        return $user;
    }

    private function createTask(User $owner, string $title, TaskStatus $status = TaskStatus::ToDo): Task
    {
        $task = (new Task($owner, $title))->setStatus($status);
        $this->em->persist($task);
        $this->em->flush();

        return $task;
    }

    private function createTasks(User $owner, int $count): void
    {
        for ($i = 1; $i <= $count; ++$i) {
            $this->em->persist(new Task($owner, 'Tâche '.$i));
        }
        $this->em->flush();
        $this->em->clear();
    }

    /** @param list<Task> $tasks @return list<string> */
    private static function titles(array $tasks): array
    {
        return array_map(static fn (Task $t): string => $t->getTitle(), $tasks);
    }

    private function createLabel(User $owner, string $name): Label
    {
        $label = new Label($owner, $name, mb_strtolower($name));
        $this->em->persist($label);
        $this->em->flush();

        return $label;
    }

    /** @param list<Label> $labels */
    private function createLabelledTask(User $owner, string $title, array $labels, TaskStatus $status = TaskStatus::ToDo): Task
    {
        $task = (new Task($owner, $title))->setStatus($status)->replaceLabels($labels);
        $this->em->persist($task);
        $this->em->flush();

        return $task;
    }

    /** @param list<Label> $labels @return list<int> */
    private static function ids(array $labels): array
    {
        return array_map(static fn (Label $l): int => (int) $l->getId(), $labels);
    }

    /** @return array{User, Label, Label, Label} */
    private function labelFixture(): array
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($alice, 'B');
        $c = $this->createLabel($alice, 'C');
        $this->createLabelledTask($alice, 'ab', [$a, $b]);
        $this->createLabelledTask($alice, 'a', [$a]);
        $this->createLabelledTask($alice, 'b', [$b]);
        $this->createLabelledTask($alice, 'none', []);

        return [$alice, $a, $b, $c];
    }

    public function testSingleLabelFilterKeepsTasksCarryingIt(): void
    {
        [$alice, $a] = $this->labelFixture();

        $items = $this->tasks->findPageByOwner($alice, null, 1, [(int) $a->getId()]);

        self::assertSame(['a', 'ab'], self::titles($items));
        self::assertSame(2, $this->tasks->countByOwner($alice, null, [(int) $a->getId()]));
    }

    public function testTwoLabelFilterIsAnAndNotAnOr(): void
    {
        [$alice, $a, $b, $c] = $this->labelFixture();

        $items = $this->tasks->findPageByOwner($alice, null, 1, self::ids([$a, $b]));

        self::assertSame(['ab'], self::titles($items));
        self::assertSame(1, $this->tasks->countByOwner($alice, null, self::ids([$a, $b])));
        self::assertSame([], $this->tasks->findPageByOwner($alice, null, 1, self::ids([$a, $c])));
        self::assertSame(0, $this->tasks->countByOwner($alice, null, self::ids([$a, $c])));
    }

    public function testLabelFilterIsCombinedWithStatus(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $this->createLabelledTask($alice, 'todo', [$a], TaskStatus::ToDo);
        $this->createLabelledTask($alice, 'done', [$a], TaskStatus::Done);
        $this->createLabelledTask($alice, 'done-sans', [], TaskStatus::Done);

        $ids = self::ids([$a]);

        self::assertSame(['done'], self::titles($this->tasks->findPageByOwner($alice, TaskStatus::Done, 1, $ids)));
        self::assertSame(1, $this->tasks->countByOwner($alice, TaskStatus::Done, $ids));
        self::assertSame(2, $this->tasks->countByOwner($alice, null, $ids));
    }

    public function testLabelFilterPaginatesWithoutDuplicatesAndTotalIsExact(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($alice, 'B');
        for ($i = 1; $i <= 21; ++$i) {
            $this->em->persist((new Task($alice, 'T'.$i))->replaceLabels([$a, $b]));
        }
        $this->em->persist(new Task($alice, 'sans'));
        $this->em->flush();
        $ids = self::ids([$a, $b]);
        $this->em->clear();
        $alice = $this->em->getRepository(User::class)->findOneBy(['email' => 'alice@example.com']);

        $page1 = $this->tasks->findPageByOwner($alice, null, 1, $ids);
        $page2 = $this->tasks->findPageByOwner($alice, null, 2, $ids);

        self::assertCount(20, $page1);
        self::assertCount(1, $page2);
        self::assertSame('T1', $page2[0]->getTitle());
        self::assertSame('T21', $page1[0]->getTitle());
        self::assertSame(21, $this->tasks->countByOwner($alice, null, $ids));
        self::assertCount(21, array_unique(array_map(static fn (Task $t) => $t->getId(), [...$page1, ...$page2])));
    }

    public function testLabelOfAnotherUserDoesNotLeakTasks(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $bobLabel = $this->createLabel($bob, 'B');
        $this->createLabelledTask($bob, 'bob', [$bobLabel]);
        $this->createLabelledTask($alice, 'alice', []);

        $ids = self::ids([$bobLabel]);

        self::assertSame([], $this->tasks->findPageByOwner($alice, null, 1, $ids));
        self::assertSame(0, $this->tasks->countByOwner($alice, null, $ids));
    }

    public function testFindPageByOwnerLoadsLabelsInThreeQueriesWithoutNPlusOne(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($alice, 'B');
        for ($i = 1; $i <= 5; ++$i) {
            $this->em->persist((new Task($alice, 'T'.$i))->replaceLabels([$a, $b]));
        }
        $this->em->flush();
        $this->em->clear();
        $alice = $this->em->getRepository(User::class)->findOneBy(['email' => 'alice@example.com']);

        $before = $this->selectCount();
        $items = $this->tasks->findPageByOwner($alice, null, 1);
        $total = $this->tasks->countByOwner($alice, null);
        foreach ($items as $task) {
            self::assertCount(2, $task->getLabels());
            self::assertTrue($task->getLabels()->isInitialized());
        }
        $after = $this->selectCount();

        self::assertSame(5, $total);
        // Com_select compte aussi le SHOW STATUS ? Non : seules les requêtes SELECT. Attendu : ids, tâches+étiquettes, total.
        self::assertSame(3, $after - $before);
    }

    private function selectCount(): int
    {
        return (int) $this->connection->fetchAssociative("SHOW SESSION STATUS LIKE 'Com_select'")['Value'];
    }

    public function testFindAllByOwnerReturnsLabelsOfOwnTasksOnly(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($alice, 'B');
        $this->createLabelledTask($alice, 'ab', [$a, $b]);
        $this->createLabelledTask($alice, 'none', []);
        $this->createLabelledTask($bob, 'bob', [$this->createLabel($bob, 'X')]);
        $this->em->clear();
        $alice = $this->em->getRepository(User::class)->findOneBy(['email' => 'alice@example.com']);

        $all = $this->tasks->findAllByOwner($alice);

        self::assertSame(['none', 'ab'], self::titles($all));
        self::assertTrue($all[1]->getLabels()->isInitialized());
        self::assertEqualsCanonicalizing(['A', 'B'], $all[1]->getLabels()->map(static fn (Label $l) => $l->getName())->toArray());
        self::assertCount(0, $all[0]->getLabels());
    }

    public function testReplaceLabelsKeepsExactlyTheNewSet(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($alice, 'B');
        $c = $this->createLabel($alice, 'C');
        $task = $this->createLabelledTask($alice, 't', [$a, $b]);

        $task->replaceLabels([$b, $c, $c]);
        $this->em->flush();

        $linked = $this->connection->fetchFirstColumn('SELECT label_id FROM task_label WHERE task_id = ? ORDER BY label_id', [$task->getId()]);
        self::assertSame(self::ids([$b, $c]), array_map('intval', $linked));
    }

    public function testDeletingTaskRemovesItsLinksAndKeepsLabels(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $task = $this->createLabelledTask($alice, 't', [$a]);
        $other = $this->createLabelledTask($alice, 'autre', [$a]);

        $this->em->remove($task);
        $this->em->flush();

        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM label'));
        self::assertSame([(int) $other->getId()], array_map('intval', $this->connection->fetchFirstColumn('SELECT task_id FROM task_label')));
    }

    public function testDeletingLabelDetachesItAndKeepsTasks(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($alice, 'B');
        $task = $this->createLabelledTask($alice, 't', [$a, $b]);

        $this->connection->executeStatement('DELETE FROM label WHERE id = ?', [$a->getId()]);

        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task'));
        self::assertSame([(int) $b->getId()], array_map('intval', $this->connection->fetchFirstColumn('SELECT label_id FROM task_label WHERE task_id = ?', [$task->getId()])));
    }

    public function testDeletingUserRemovesLabelsAndLinksOfThatUserOnly(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $this->createLabelledTask($alice, 'A', [$this->createLabel($alice, 'LA')]);
        $this->createLabelledTask($bob, 'B', [$this->createLabel($bob, 'LB')]);

        $this->connection->executeStatement('DELETE FROM app_user WHERE id = ?', [$alice->getId()]);

        self::assertSame(['LB'], $this->connection->fetchFirstColumn('SELECT name FROM label'));
        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task_label'));
        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task'));
    }

    public function testFindOneByIdAndOwnerReturnsOwnTask(): void
    {
        $alice = $this->createUser('alice@example.test');
        $task = $this->createTask($alice, 'Mienne');

        $found = $this->tasks->findOneByIdAndOwner((int) $task->getId(), $alice);

        self::assertNotNull($found);
        self::assertSame($task->getId(), $found->getId());
    }

    public function testFindOneByIdAndOwnerHidesTaskOfAnotherUser(): void
    {
        $alice = $this->createUser('alice@example.test');
        $bob = $this->createUser('bob@example.test');
        $task = $this->createTask($bob, 'Celle de Bob');

        self::assertNull($this->tasks->findOneByIdAndOwner((int) $task->getId(), $alice));
    }

    public function testFindOneByIdAndOwnerReturnsNullForMissingTask(): void
    {
        $alice = $this->createUser('alice@example.test');

        self::assertNull($this->tasks->findOneByIdAndOwner(999999, $alice));
    }

    public function testFindPageByOwnerReturnsOnlyOwnTasks(): void
    {
        $alice = $this->createUser('alice@example.test');
        $bob = $this->createUser('bob@example.test');
        $this->createTask($alice, 'A1');
        $this->createTask($bob, 'B1');
        $this->createTask($alice, 'A2');
        $this->createTask($bob, 'B2');

        $items = $this->tasks->findPageByOwner($alice, null, 1);

        self::assertCount(2, $items);
        foreach ($items as $task) {
            self::assertSame($alice->getId(), $task->getOwner()->getId());
        }
    }

    public function testCountByOwnerCountsOnlyOwnTasks(): void
    {
        $alice = $this->createUser('alice@example.test');
        $bob = $this->createUser('bob@example.test');
        $this->createTask($alice, 'A1');
        $this->createTask($alice, 'A2');
        $this->createTask($alice, 'A3');
        $this->createTask($bob, 'B1');

        self::assertSame(3, $this->tasks->countByOwner($alice, null));
        self::assertSame(1, $this->tasks->countByOwner($bob, null));
    }

    public function testFindPageByOwnerReturnsEmptyListForUserWithoutTask(): void
    {
        $alice = $this->createUser('alice@example.test');
        $bob = $this->createUser('bob@example.test');
        $this->createTask($bob, 'B1');

        self::assertSame([], $this->tasks->findPageByOwner($alice, null, 1));
        self::assertSame(0, $this->tasks->countByOwner($alice, null));
    }

    public function testStatusFilterKeepsOnlyMatchingTasksForPageAndTotal(): void
    {
        $alice = $this->createUser('alice@example.test');
        $bob = $this->createUser('bob@example.test');
        $this->createTask($alice, 'todo', TaskStatus::ToDo);
        $this->createTask($alice, 'doing1', TaskStatus::InProgress);
        $this->createTask($alice, 'doing2', TaskStatus::InProgress);
        $this->createTask($alice, 'done', TaskStatus::Done);
        $this->createTask($bob, 'doing-bob', TaskStatus::InProgress);

        $items = $this->tasks->findPageByOwner($alice, TaskStatus::InProgress, 1);

        self::assertSame(['doing2', 'doing1'], self::titles($items));
        self::assertSame(2, $this->tasks->countByOwner($alice, TaskStatus::InProgress));
        self::assertSame(1, $this->tasks->countByOwner($alice, TaskStatus::Done));
        self::assertSame(4, $this->tasks->countByOwner($alice, null));
    }

    public function testFindPageByOwnerOrdersByIdDescending(): void
    {
        $alice = $this->createUser('alice@example.test');
        $first = $this->createTask($alice, 'première');
        $second = $this->createTask($alice, 'deuxième');
        $third = $this->createTask($alice, 'troisième');

        $ids = array_map(static fn (Task $t): ?int => $t->getId(), $this->tasks->findPageByOwner($alice, null, 1));

        self::assertSame([$third->getId(), $second->getId(), $first->getId()], $ids);
    }

    public function testPagesHoldTwentyTasksAndTotalCountsAll(): void
    {
        $alice = $this->createUser('alice@example.test');
        $this->createTasks($alice, 21);
        $alice = $this->em->getRepository(User::class)->findOneBy(['email' => 'alice@example.test']);

        $page1 = $this->tasks->findPageByOwner($alice, null, 1);
        $page2 = $this->tasks->findPageByOwner($alice, null, 2);

        self::assertCount(20, $page1);
        self::assertCount(1, $page2);
        self::assertSame('Tâche 1', $page2[0]->getTitle());
        self::assertSame('Tâche 21', $page1[0]->getTitle());
        self::assertSame(21, $this->tasks->countByOwner($alice, null));
    }

    public function testExactlyTwentyTasksFitOnOnePage(): void
    {
        $alice = $this->createUser('alice@example.test');
        $this->createTasks($alice, 20);
        $alice = $this->em->getRepository(User::class)->findOneBy(['email' => 'alice@example.test']);

        self::assertCount(20, $this->tasks->findPageByOwner($alice, null, 1));
        self::assertSame([], $this->tasks->findPageByOwner($alice, null, 2));
    }

    public function testPageBeyondTheEndIsEmptyButTotalStaysReal(): void
    {
        $alice = $this->createUser('alice@example.test');
        $this->createTasks($alice, 21);
        $alice = $this->em->getRepository(User::class)->findOneBy(['email' => 'alice@example.test']);

        self::assertSame([], $this->tasks->findPageByOwner($alice, null, 3));
        self::assertSame(21, $this->tasks->countByOwner($alice, null));
    }

    public function testDeletingUserCascadesToTasksAndTokensOfThatUserOnly(): void
    {
        $alice = $this->createUser('alice@example.test');
        $bob = $this->createUser('bob@example.test');
        $this->createTask($alice, 'A1');
        $this->createTask($alice, 'A2');
        $this->createTask($bob, 'B1');
        $this->em->persist(new AccessToken($alice, str_repeat('a', 64), time() + 3600));
        $this->em->flush();

        $this->em->remove($alice);
        $this->em->flush();

        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task'));
        self::assertSame(0, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM access_token'));
        self::assertSame('B1', $this->connection->fetchOne('SELECT title FROM task'));
    }

    public function testFindValidByHashIgnoresExpiredToken(): void
    {
        $alice = $this->createUser('alice@example.test');
        $now = 1_800_000_000;
        $this->em->persist(new AccessToken($alice, str_repeat('b', 64), $now - 1));
        $this->em->persist(new AccessToken($alice, str_repeat('c', 64), $now + 1));
        $this->em->flush();
        $this->em->clear();

        self::assertNull($this->tokens->findValidByHash(str_repeat('b', 64), $now));
        self::assertNotNull($this->tokens->findValidByHash(str_repeat('c', 64), $now));
    }

    public function testTokenExpiringExactlyNowIsExpired(): void
    {
        $alice = $this->createUser('alice@example.test');
        $now = 1_800_000_000;
        $this->em->persist(new AccessToken($alice, str_repeat('d', 64), $now));
        $this->em->flush();
        $this->em->clear();

        self::assertNull($this->tokens->findValidByHash(str_repeat('d', 64), $now));
    }

    public function testDeleteExpiredRemovesOnlyExpiredTokens(): void
    {
        $alice = $this->createUser('alice@example.test');
        $now = 1_800_000_000;
        $this->em->persist(new AccessToken($alice, str_repeat('1', 64), $now - 10));
        $this->em->persist(new AccessToken($alice, str_repeat('2', 64), $now));
        $this->em->persist(new AccessToken($alice, str_repeat('3', 64), $now + 1));
        $this->em->flush();

        $deleted = $this->tokens->deleteExpired($now);

        self::assertSame(2, $deleted);
        self::assertSame(
            [str_repeat('3', 64)],
            $this->connection->fetchFirstColumn('SELECT token_hash FROM access_token'),
        );
    }
}
