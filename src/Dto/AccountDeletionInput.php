<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

/**
 * Entrée de suppression de compte : le mot de passe de confirmation seulement.
 * Aucune règle de longueur : un mot de passe trop court est simplement incorrect (403).
 * Pas d'identifiant ni d'e-mail : le compte visé est toujours celui du jeton.
 */
final readonly class AccountDeletionInput
{
    public function __construct(
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'Le mot de passe est obligatoire.'),
            new Assert\Type(type: 'string', message: 'Le mot de passe doit être une chaîne de caractères.'),
            new Assert\NotBlank(message: 'Le mot de passe est obligatoire.'),
        ])]
        public mixed $password = null,
    ) {
    }
}
