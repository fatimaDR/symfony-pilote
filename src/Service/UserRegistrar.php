<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\User;
use App\Exception\EmailAlreadyUsedException;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\Persistence\ManagerRegistry;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

final readonly class UserRegistrar
{
    public function __construct(
        private EntityManagerInterface $em,
        private ManagerRegistry $registry,
        private UserPasswordHasherInterface $hasher,
    ) {
    }

    /**
     * L'unicité repose sur l'index unique : aucune vérification préalable,
     * donc aucune fenêtre de concurrence.
     *
     * @throws EmailAlreadyUsedException
     */
    public function register(string $email, string $plainPassword): User
    {
        $user = new User($email, '');
        $user->setPassword($this->hasher->hashPassword($user, $plainPassword));

        try {
            $this->em->persist($user);
            $this->em->flush();
        } catch (UniqueConstraintViolationException) {
            // L'EntityManager est fermé après l'exception : on le remplace.
            $this->registry->resetManager();

            throw new EmailAlreadyUsedException();
        }

        return $user;
    }
}
