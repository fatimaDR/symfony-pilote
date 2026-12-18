<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\Label;
use App\Entity\Task;
use App\Entity\User;
use App\Repository\LabelRepository;
use App\Repository\UserRepository;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * LabelRepository et UserRepository::lockForUpdate sur la base de test (CA132, CA143, CA156, CA165, CA166, CA180).
 */
final class LabelRepositoryTest extends KernelTestCase
{
    private EntityManagerInterface $em;
    private Connection $connection;
    private LabelRepository $labels;
    private UserRepository $users;

    protected function setUp(): void
    {
        self::bootKernel();
        $container = self::getContainer();
        $this->em = $container->get(EntityManagerInterface::class);
        $this->connection = $container->get(Connection::class);
        $this->labels = $container->get(LabelRepository::class);
        $this->users = $container->get(UserRepository::class);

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

    private function createLabel(User $owner, string $name, ?string $key = null): Label
    {
        $label = new Label($owner, $name, $key ?? mb_strtolower($name));
        $this->em->persist($label);
        $this->em->flush();

        return $label;
    }

    private function attach(User $owner, Label $label, int $tasks): void
    {
        for ($i = 0; $i < $tasks; ++$i) {
            $this->em->persist((new Task($owner, 'T'.$i))->replaceLabels([$label]));
        }
        $this->em->flush();
    }

    public function testFindOwnedByIdsReturnsOnlyOwnLabelsSortedByKey(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $z = $this->createLabel($alice, 'Zèbre', 'zebre');
        $e = $this->createLabel($alice, 'Été', 'ete');
        $b = $this->createLabel($bob, 'Bob', 'bob');

        $found = $this->labels->findOwnedByIds($alice, [(int) $z->getId(), (int) $e->getId(), (int) $b->getId()]);

        self::assertSame(['Été', 'Zèbre'], array_map(static fn (Label $l) => $l->getName(), $found));
        self::assertSame([], $this->labels->findOwnedByIds($alice, []));
        self::assertSame([], $this->labels->findOwnedByIds($alice, [(int) $b->getId()]));
    }

    public function testCountOwnedAmongIgnoresLabelsOfAnotherUser(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $a = $this->createLabel($alice, 'A');
        $b = $this->createLabel($bob, 'B');
        $ids = [(int) $a->getId(), (int) $b->getId(), 999999];

        self::assertSame(1, $this->labels->countOwnedAmong($alice, $ids));
        self::assertSame(1, $this->labels->countOwnedAmong($bob, $ids));
        self::assertSame(0, $this->labels->countOwnedAmong($alice, []));
    }

    public function testCountByOwnerCountsOnlyOwnLabels(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $this->createLabel($alice, 'A');
        $this->createLabel($alice, 'B');
        $this->createLabel($bob, 'C');
        $carol = $this->createUser('carol@example.com');

        self::assertSame(2, $this->labels->countByOwner($alice));
        self::assertSame(1, $this->labels->countByOwner($bob));
        self::assertSame(0, $this->labels->countByOwner($carol));
    }

    public function testFindRowsByOwnerSortsByKeyAndCountsTasks(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $z = $this->createLabel($alice, 'Zèbre', 'zebre');
        $e = $this->createLabel($alice, 'Été', 'ete');
        $unused = $this->createLabel($alice, 'Aucune', 'aucune');
        $this->attach($alice, $z, 1);
        $this->attach($alice, $e, 3);
        $this->createLabel($bob, 'Bob', 'bob');

        $rows = $this->labels->findRowsByOwner($alice);

        self::assertSame([
            ['id' => $unused->getId(), 'name' => 'Aucune', 'taskCount' => 0],
            ['id' => $e->getId(), 'name' => 'Été', 'taskCount' => 3],
            ['id' => $z->getId(), 'name' => 'Zèbre', 'taskCount' => 1],
        ], $rows);
    }

    public function testFindRowByIdAndOwnerReturnsRowWithTaskCount(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $this->attach($alice, $a, 2);

        self::assertSame(
            ['id' => $a->getId(), 'name' => 'A', 'taskCount' => 2],
            $this->labels->findRowByIdAndOwner((int) $a->getId(), $alice),
        );
    }

    public function testFindRowByIdAndOwnerHidesLabelOfAnotherUserAndMissingOne(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $b = $this->createLabel($bob, 'B');

        self::assertNull($this->labels->findRowByIdAndOwner((int) $b->getId(), $alice));
        self::assertNull($this->labels->findRowByIdAndOwner(999999, $alice));
    }

    public function testDeleteByIdAndOwnerDeletesOwnLabelAndDetachesItFromTasks(): void
    {
        $alice = $this->createUser('alice@example.com');
        $a = $this->createLabel($alice, 'A');
        $this->attach($alice, $a, 2);

        self::assertSame(1, $this->labels->deleteByIdAndOwner((int) $a->getId(), $alice));

        self::assertSame(0, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM label'));
        self::assertSame(0, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task_label'));
        self::assertSame(2, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task'));
    }

    public function testDeleteByIdAndOwnerRefusesLabelOfAnotherUser(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $b = $this->createLabel($bob, 'B');
        $this->attach($bob, $b, 1);

        self::assertSame(0, $this->labels->deleteByIdAndOwner((int) $b->getId(), $alice));
        self::assertSame(0, $this->labels->deleteByIdAndOwner(999999, $alice));

        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM label'));
        self::assertSame(1, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM task_label'));
    }

    public function testLockForUpdateReturnsTrueForExistingUserInTransaction(): void
    {
        $alice = $this->createUser('alice@example.com');

        $result = $this->em->wrapInTransaction(fn (): bool => $this->users->lockForUpdate((int) $alice->getId()));

        self::assertTrue($result);
    }

    public function testLockForUpdateReturnsFalseForMissingUser(): void
    {
        $this->createUser('alice@example.com');

        $result = $this->em->wrapInTransaction(fn (): bool => $this->users->lockForUpdate(999999));

        self::assertFalse($result);
    }

    public function testNameKeyUniquenessIsPerOwner(): void
    {
        $alice = $this->createUser('alice@example.com');
        $bob = $this->createUser('bob@example.com');
        $this->createLabel($alice, 'Café', 'cafe');
        $this->createLabel($bob, 'Café', 'cafe');

        self::assertSame(2, (int) $this->connection->fetchOne('SELECT COUNT(*) FROM label'));

        $this->expectException(\Doctrine\DBAL\Exception\UniqueConstraintViolationException::class);
        $this->connection->executeStatement(
            'INSERT INTO label (owner_id, name, name_key) VALUES (?, ?, ?)',
            [$alice->getId(), 'CAFE', 'cafe'],
        );
    }
}
