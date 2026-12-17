<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\Task;
use App\Entity\User;
use App\Enum\TaskStatus;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<Task>
 */
class TaskRepository extends ServiceEntityRepository
{
    public const PER_PAGE = 20;

    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Task::class);
    }

    /** Une tâche d'autrui et une tâche inexistante donnent le même résultat : null. */
    public function findOneByIdAndOwner(int $id, User $owner): ?Task
    {
        return $this->findOneBy(['id' => $id, 'owner' => $owner]);
    }

    /**
     * Page de tâches du propriétaire, id décroissant, PER_PAGE par page.
     * $page est supposée valide (>= 1) : le contrôle appartient à l'appelant.
     *
     * @return list<Task>
     */
    public function findPageByOwner(User $owner, ?TaskStatus $status, int $page): array
    {
        $qb = $this->createQueryBuilder('t')
            ->where('t.owner = :owner')
            ->setParameter('owner', $owner)
            ->orderBy('t.id', 'DESC')
            ->setFirstResult(($page - 1) * self::PER_PAGE)
            ->setMaxResults(self::PER_PAGE);

        if (null !== $status) {
            $qb->andWhere('t.status = :status')->setParameter('status', $status);
        }

        return array_values($qb->getQuery()->getResult());
    }

    /** Total des tâches du propriétaire pour le même filtre. */
    public function countByOwner(User $owner, ?TaskStatus $status): int
    {
        $qb = $this->createQueryBuilder('t')
            ->select('COUNT(t.id)')
            ->where('t.owner = :owner')
            ->setParameter('owner', $owner);

        if (null !== $status) {
            $qb->andWhere('t.status = :status')->setParameter('status', $status);
        }

        return (int) $qb->getQuery()->getSingleScalarResult();
    }

    /**
     * Toutes les tâches du propriétaire, id décroissant, sans pagination (export, CA95).
     *
     * @return list<Task>
     */
    public function findAllByOwner(User $owner): array
    {
        return array_values($this->createQueryBuilder('t')
            ->where('t.owner = :owner')
            ->setParameter('owner', $owner)
            ->orderBy('t.id', 'DESC')
            ->getQuery()
            ->getResult());
    }
}
