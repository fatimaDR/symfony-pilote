<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\AccessToken;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<AccessToken>
 */
class AccessTokenRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, AccessToken::class);
    }

    /** Jeton valide : expire strictement après $now (secondes Unix). Utilisateur chargé par jointure. */
    public function findValidByHash(string $tokenHash, int $now): ?AccessToken
    {
        return $this->createQueryBuilder('t')
            ->addSelect('u')
            ->innerJoin('t.user', 'u')
            ->where('t.tokenHash = :hash')
            ->andWhere('t.expiresAt > :now')
            ->setParameter('hash', $tokenHash)
            ->setParameter('now', $now)
            ->getQuery()
            ->getOneOrNullResult();
    }

    /** Supprime les jetons expirés et renvoie leur nombre. */
    public function deleteExpired(int $now): int
    {
        return (int) $this->createQueryBuilder('t')
            ->delete()
            ->where('t.expiresAt <= :now')
            ->setParameter('now', $now)
            ->getQuery()
            ->execute();
    }

    /** Supprime le jeton de ce hachage et renvoie le nombre de lignes supprimées (0 ou 1). */
    public function deleteByHash(string $tokenHash): int
    {
        return (int) $this->createQueryBuilder('t')
            ->delete()
            ->where('t.tokenHash = :hash')
            ->setParameter('hash', $tokenHash)
            ->getQuery()
            ->execute();
    }
}
