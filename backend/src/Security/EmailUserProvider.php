<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\User;
use App\Repository\UserRepository;
use Symfony\Component\Security\Core\Exception\UnsupportedUserException;
use Symfony\Component\Security\Core\Exception\UserNotFoundException;
use Symfony\Component\Security\Core\User\UserInterface;
use Symfony\Component\Security\Core\User\UserProviderInterface;

/**
 * Fournisseur d'utilisateurs par e-mail, insensible à la casse
 * (les e-mails sont enregistrés en minuscules).
 *
 * @implements UserProviderInterface<User>
 */
final readonly class EmailUserProvider implements UserProviderInterface
{
    public function __construct(private UserRepository $users)
    {
    }

    public function loadUserByIdentifier(string $identifier): UserInterface
    {
        $user = $this->users->findOneByEmail($identifier) ?? throw new UserNotFoundException();

        // La collation MySQL assimile é=e, ł=l, ø=o… : seul l'e-mail strictement identique est accepté,
        // sinon des variantes contourneraient la limitation des essais (clé par e-mail).
        if ($user->getEmail() !== mb_strtolower($identifier)) {
            throw new UserNotFoundException();
        }

        return $user;
    }

    public function refreshUser(UserInterface $user): UserInterface
    {
        if (!$user instanceof User) {
            throw new UnsupportedUserException();
        }

        return $this->loadUserByIdentifier($user->getUserIdentifier());
    }

    public function supportsClass(string $class): bool
    {
        return User::class === $class || is_subclass_of($class, User::class);
    }
}
