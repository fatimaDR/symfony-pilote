<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\AccessToken;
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
