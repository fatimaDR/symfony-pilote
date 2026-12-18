<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\Label;
use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * Toute requête filtre sur le propriétaire : « autrui » et « inexistant » sont indiscernables.
 *
 * @extends ServiceEntityRepository<Label>
 */
class LabelRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, Label::class);
    }

    /**
     * Étiquettes du propriétaire parmi les identifiants, triées par clé.
     *
     * @param list<int> $ids
     *
     * @return list<Label>
     */
    public function findOwnedByIds(User $owner, array $ids): array
    {
        if ([] === $ids) {
            return [];
        }

        return array_values($this->createQueryBuilder('l')
            ->where('l.owner = :owner')
            ->andWhere('l.id IN (:ids)')
            ->setParameter('owner', $owner)
            ->setParameter('ids', $ids)
            ->orderBy('l.nameKey', 'ASC')
            ->getQuery()
            ->getResult());
    }

    /** @param list<int> $ids */
    public function countOwnedAmong(User $owner, array $ids): int
    {
        if ([] === $ids) {
            return 0;
        }

        return (int) $this->createQueryBuilder('l')
            ->select('COUNT(l.id)')
            ->where('l.owner = :owner')
            ->andWhere('l.id IN (:ids)')
            ->setParameter('owner', $owner)
            ->setParameter('ids', $ids)
            ->getQuery()
            ->getSingleScalarResult();
    }

    public function countByOwner(User $owner): int
    {
        return (int) $this->createQueryBuilder('l')
            ->select('COUNT(l.id)')
            ->where('l.owner = :owner')
            ->setParameter('owner', $owner)
            ->getQuery()
            ->getSingleScalarResult();
    }

    /**
     * Lignes {id, name, taskCount} triées par clé (au plus 50, sans pagination).
     *
     * @return list<array{id: int, name: string, taskCount: int}>
     */
    public function findRowsByOwner(User $owner): array
    {
        $rows = $this->getEntityManager()->getConnection()->fetchAllAssociative(
            'SELECT l.id, l.name, COUNT(tl.task_id) AS task_count FROM label l'
            .' LEFT JOIN task_label tl ON tl.label_id = l.id'
            .' WHERE l.owner_id = ? GROUP BY l.id, l.name, l.name_key ORDER BY l.name_key ASC, l.id ASC',
            [$owner->getId()],
        );

        return array_map(static fn (array $r): array => [
            'id' => (int) $r['id'],
            'name' => (string) $r['name'],
            'taskCount' => (int) $r['task_count'],
        ], $rows);
    }

    /** @return array{id: int, name: string, taskCount: int}|null */
    public function findRowByIdAndOwner(int $id, User $owner): ?array
    {
        $r = $this->getEntityManager()->getConnection()->fetchAssociative(
            'SELECT l.id, l.name, (SELECT COUNT(*) FROM task_label tl WHERE tl.label_id = l.id) AS task_count'
            .' FROM label l WHERE l.id = ? AND l.owner_id = ?',
            [$id, $owner->getId()],
        );

        if (false === $r) {
            return null;
        }

        return ['id' => (int) $r['id'], 'name' => (string) $r['name'], 'taskCount' => (int) $r['task_count']];
    }

    /** Une seule instruction, avec le propriétaire : renvoie 0 pour autrui comme pour inexistant. */
    public function deleteByIdAndOwner(int $id, User $owner): int
    {
        return (int) $this->createQueryBuilder('l')
            ->delete()
            ->where('l.id = :id')
            ->andWhere('l.owner = :owner')
            ->setParameter('id', $id)
            ->setParameter('owner', $owner)
            ->getQuery()
            ->execute();
    }
}
