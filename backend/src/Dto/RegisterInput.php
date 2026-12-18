<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

/**
 * Entrée d'inscription. Champs `mixed` : le type est contrôlé par les
 * contraintes, pour signaler tous les champs en erreur d'un coup (CA3).
 */
final readonly class RegisterInput
{
    public function __construct(
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'L\'e-mail est obligatoire.'),
            new Assert\Type(type: 'string', message: 'L\'e-mail doit être une chaîne de caractères.'),
            new Assert\NotBlank(message: 'L\'e-mail est obligatoire.'),
            new Assert\Length(max: 180, maxMessage: 'L\'e-mail ne doit pas dépasser 180 caractères.'),
            new Assert\Email(message: 'L\'e-mail n\'est pas valide.', mode: Assert\Email::VALIDATION_MODE_HTML5),
        ])]
        public mixed $email = null,
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'Le mot de passe est obligatoire.'),
            new Assert\Type(type: 'string', message: 'Le mot de passe doit être une chaîne de caractères.'),
            new Assert\Length(min: 12, minMessage: 'Le mot de passe doit contenir au moins 12 caractères.'),
            // bcrypt ignore tout au-delà de 72 octets : on refuse plutôt que de tronquer.
            new Assert\Length(max: 72, maxMessage: 'Le mot de passe ne doit pas dépasser 72 octets.', countUnit: Assert\Length::COUNT_BYTES),
        ])]
        public mixed $password = null,
    ) {
    }
}
