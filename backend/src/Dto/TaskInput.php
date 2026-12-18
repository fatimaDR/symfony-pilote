<?php

declare(strict_types=1);

namespace App\Dto;

use App\Entity\Task;
use App\Enum\TaskPriority;
use App\Enum\TaskStatus;
use Symfony\Component\Validator\Constraints as Assert;
use Symfony\Component\Validator\Context\ExecutionContextInterface;

/**
 * Entrée de création et de modification d'une tâche. Champs `mixed` contrôlés par
 * `Sequentially` (type, puis contenu) : tous les champs fautifs sont signalés d'un coup.
 * Pas de propriétaire ni d'identifiant ici : ils ne viennent jamais de la requête.
 */
final readonly class TaskInput
{
    public function __construct(
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'Le titre est obligatoire.'),
            new Assert\Type(type: 'string', message: 'Le titre doit être une chaîne de caractères.'),
            new Assert\NotBlank(message: 'Le titre ne doit pas être vide.', normalizer: 'trim'),
            // Au moins un caractère visible : ni espaces (dont insécables), ni caractères de contrôle ou de format
            // (\u200b, \u200d seuls…), ni remplisseurs invisibles. Un emoji composé (avec \u200d) reste valide.
            new Assert\Regex(
                pattern: '/[^\p{Z}\p{C}\x{115F}\x{1160}\x{2800}\x{3164}\x{FFA0}\x{FE00}-\x{FE0F}]/u',
                message: 'Le titre ne doit pas être vide.',
            ),
            new Assert\Length(max: 120, maxMessage: 'Le titre ne doit pas dépasser 120 caractères.'),
        ])]
        public mixed $title = null,
        #[Assert\Sequentially([
            new Assert\Type(type: 'string', message: 'La description doit être une chaîne de caractères ou null.'),
            new Assert\Length(max: 2000, maxMessage: 'La description ne doit pas dépasser 2000 caractères.'),
        ])]
        public mixed $description = null,
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'Le statut ne peut pas être null.'),
            new Assert\Type(type: 'string', message: 'Le statut doit être une chaîne de caractères.'),
            new Assert\Choice(
                choices: [TaskStatus::ToDo->value, TaskStatus::InProgress->value, TaskStatus::Done->value],
                message: 'Le statut doit être a_faire, en_cours ou terminee.',
            ),
        ])]
        public mixed $status = TaskStatus::ToDo->value,
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'La priorité ne peut pas être null.'),
            new Assert\Type(type: 'string', message: 'La priorité doit être une chaîne de caractères.'),
            new Assert\Choice(
                choices: [TaskPriority::Low->value, TaskPriority::Normal->value, TaskPriority::High->value],
                message: 'La priorité doit être basse, normale ou haute.',
            ),
        ])]
        public mixed $priority = TaskPriority::Normal->value,
        #[Assert\Sequentially([
            new Assert\Type(type: 'string', message: 'L\'échéance doit être une date AAAA-MM-JJ ou null.'),
            // Date ignore la chaîne vide : on la refuse ici (null reste permis).
            new Assert\NotBlank(allowNull: true, message: 'L\'échéance doit être une date réelle au format AAAA-MM-JJ.'),
            new Assert\Date(message: 'L\'échéance doit être une date réelle au format AAAA-MM-JJ.'),
        ])]
        public mixed $dueDate = null,
        /** Contrôlé par validateLabelIds(), seulement si $labelIdsProvided : absent = étiquettes inchangées. */
        public mixed $labelIds = null,
        public bool $labelIdsProvided = false,
    ) {
    }

    #[Assert\Callback]
    public function validateLabelIds(ExecutionContextInterface $context): void
    {
        if (!$this->labelIdsProvided) {
            return;
        }

        $ids = $this->labelIds;
        if (!\is_array($ids) || !array_is_list($ids)) {
            $context->buildViolation('Les étiquettes doivent être une liste d\'identifiants.')->atPath('labelIds')->addViolation();

            return;
        }
        foreach ($ids as $id) {
            if (!\is_int($id) || $id < 1) {
                $context->buildViolation('Chaque identifiant d\'étiquette doit être un entier positif.')->atPath('labelIds')->addViolation();

                return;
            }
        }
        if (\count(array_unique($ids)) > Task::MAX_LABELS) {
            $context->buildViolation('Une tâche porte 10 étiquettes au plus.')->atPath('labelIds')->addViolation();
        }
    }

    /**
     * Identifiants distincts, dans l'ordre reçu (CA151). À n'appeler qu'après validation.
     *
     * @return list<int>
     */
    public function distinctLabelIds(): array
    {
        if (!$this->labelIdsProvided || !\is_array($this->labelIds)) {
            return [];
        }

        return array_values(array_unique(array_filter($this->labelIds, \is_int(...))));
    }
}
