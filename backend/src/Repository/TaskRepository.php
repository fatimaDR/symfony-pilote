<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\Task;
use App\Entity\User;
use App\Enum\TaskStatus;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\ORM\QueryBuilder;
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
     * Filtre ET sur $labelIds (une condition MEMBER OF par étiquette). 2 requêtes : les id, puis les tâches avec leurs étiquettes.
     *
     * @param list<int> $labelIds
     *
     * @return list<Task>
     */
    public function findPageByOwner(User $owner, ?TaskStatus $status, int $page, array $labelIds = []): array
    {
        $qb = $this->createQueryBuilder('t')
            ->select('t.id')
            ->orderBy('t.id', 'DESC')
            ->setFirstResult(($page - 1) * self::PER_PAGE)
            ->setMaxResults(self::PER_PAGE);
        $this->applyFilters($qb, $owner, $status, $labelIds);

        $ids = array_map('intval', $qb->getQuery()->getSingleColumnResult());
        if ([] === $ids) {
            return [];
        }

        return array_values($this->createQueryBuilder('t')
            ->addSelect('l')
            ->leftJoin('t.labels', 'l')
            ->where('t.id IN (:ids)')
            ->setParameter('ids', $ids)
            ->orderBy('t.id', 'DESC')
            ->getQuery()
            ->getResult());
    }

    /**
     * Total des tâches du propriétaire pour le même filtre.
     *
     * @param list<int> $labelIds
     */
    public function countByOwner(User $owner, ?TaskStatus $status, array $labelIds = []): int
    {
        $qb = $this->createQueryBuilder('t')->select('COUNT(t.id)');
        $this->applyFilters($qb, $owner, $status, $labelIds);

        return (int) $qb->getQuery()->getSingleScalarResult();
    }

    /**
     * Toutes les tâches du propriétaire, id décroissant, sans pagination (export, CA95), étiquettes jointes.
     *
     * @return list<Task>
     */
    public function findAllByOwner(User $owner): array
    {
        return array_values($this->createQueryBuilder('t')
            ->addSelect('l')
            ->leftJoin('t.labels', 'l')
            ->where('t.owner = :owner')
            ->setParameter('owner', $owner)
            ->orderBy('t.id', 'DESC')
            ->getQuery()
            ->getResult());
    }

    /** @param list<int> $labelIds */
    private function applyFilters(QueryBuilder $qb, User $owner, ?TaskStatus $status, array $labelIds): void
    {
        $qb->where('t.owner = :owner')->setParameter('owner', $owner);

        if (null !== $status) {
            $qb->andWhere('t.status = :status')->setParameter('status', $status);
        }

        foreach (array_values($labelIds) as $i => $labelId) {
            $qb->andWhere(sprintf(':label%d MEMBER OF t.labels', $i))->setParameter('label'.$i, $labelId);
        }
    }
}
