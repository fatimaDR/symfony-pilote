<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<User>
 */
class UserRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, User::class);
    }

    /** L'e-mail est enregistré en minuscules : la recherche l'est aussi. */
    public function findOneByEmail(string $email): ?User
    {
        return $this->findOneBy(['email' => mb_strtolower($email)]);
    }

    /**
     * Supprime le compte en une seule instruction SQL : MySQL efface jetons et tâches par cascade,
     * tout ou rien. Renvoie le nombre de lignes supprimées (0 ou 1).
     */
    public function deleteById(int $id): int
    {
        return (int) $this->createQueryBuilder('u')
            ->delete()
            ->where('u.id = :id')
            ->setParameter('id', $id)
            ->getQuery()
            ->execute();
    }

    /**
     * Verrou de ligne : doit être la première instruction de la transaction (ADR 006).
     * Renvoie false si le compte n'existe pas.
     */
    public function lockForUpdate(int $id): bool
    {
        return false !== $this->getEntityManager()->getConnection()
            ->fetchOne('SELECT id FROM app_user WHERE id = ? FOR UPDATE', [$id]);
    }
}
