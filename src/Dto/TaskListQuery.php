<?php

declare(strict_types=1);

namespace App\Dto;

use App\Enum\TaskStatus;
use Symfony\Component\Validator\Constraints as Assert;

/**
 * Paramètres de GET /api/tasks. Valeurs `mixed` : la requête peut apporter un
 * tableau (page[]=1), refusé par les contraintes plutôt que par une erreur de type.
 * Absent = null = valeur par défaut. Chaîne vide = invalide.
 */
final readonly class TaskListQuery
{
    /** Au plus 9 chiffres : le décalage SQL (page - 1) * 20 reste très loin du dépassement d'entier. */
    private const PAGE_PATTERN = '/^[1-9][0-9]{0,8}$/D';

    public function __construct(
        #[Assert\Sequentially([
            new Assert\Type(type: 'string', message: 'La page doit être un entier supérieur ou égal à 1.'),
            // Regex ignore la chaîne vide : on la refuse ici (null = paramètre absent, permis).
            new Assert\NotBlank(allowNull: true, message: 'La page doit être un entier supérieur ou égal à 1.'),
            new Assert\Regex(pattern: self::PAGE_PATTERN, message: 'La page doit être un entier supérieur ou égal à 1.'),
        ])]
        public mixed $page = null,
        #[Assert\Sequentially([
            new Assert\Type(type: 'string', message: 'Le statut doit être une chaîne de caractères.'),
            new Assert\Choice(
                choices: [TaskStatus::ToDo->value, TaskStatus::InProgress->value, TaskStatus::Done->value],
                message: 'Le statut doit être a_faire, en_cours ou terminee.',
            ),
        ])]
        public mixed $status = null,
    ) {
    }

    /** À n'appeler qu'après validation. */
    public function pageNumber(): int
    {
        return \is_string($this->page) ? (int) $this->page : 1;
    }

    /** À n'appeler qu'après validation. */
    public function statusFilter(): ?TaskStatus
    {
        return \is_string($this->status) ? TaskStatus::from($this->status) : null;
    }
}
