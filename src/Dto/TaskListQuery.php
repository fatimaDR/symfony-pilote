<?php

declare(strict_types=1);

namespace App\Dto;

use App\Enum\TaskStatus;
use Symfony\Component\Validator\Constraints as Assert;
use Symfony\Component\Validator\Context\ExecutionContextInterface;

/**
 * Paramètres de GET /api/tasks. Valeurs `mixed` : la requête peut apporter un
 * tableau (page[]=1), refusé par les contraintes plutôt que par une erreur de type.
 * Absent = null = valeur par défaut. Chaîne vide = invalide.
 */
final readonly class TaskListQuery
{
    /** Au plus 9 chiffres : le décalage SQL (page - 1) * 20 reste très loin du dépassement d'entier. */
    private const PAGE_PATTERN = '/^[1-9][0-9]{0,8}$/D';

    public const MAX_LABELS = 5;

    /** Valeurs brutes (doublons compris) examinées au plus ; au-delà, refus immédiat. */
    private const MAX_RAW_LABELS = 50;

    private const LABEL_PATTERN = '/^[1-9][0-9]{0,9}$/D';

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
        /** null (absent) ou liste des valeurs brutes de `label` ; tout le reste est invalide. */
        public mixed $label = null,
    ) {
    }

    #[Assert\Callback]
    public function validateLabel(ExecutionContextInterface $context): void
    {
        if (null === $this->label) {
            return;
        }

        // Même message pour une valeur vide, non numérique ou mal formée (CA161) ; la propriété est vérifiée ensuite.
        $unknown = static fn () => $context->buildViolation('Étiquette inconnue.')->atPath('label')->addViolation();
        if (!\is_array($this->label) || !array_is_list($this->label)) {
            $unknown();

            return;
        }
        // Plafond brut avant tout parcours : au-delà, inutile de contrôler les valeurs une à une.
        if (\count($this->label) > self::MAX_RAW_LABELS) {
            $context->buildViolation('Le filtre accepte 5 étiquettes au plus.')->atPath('label')->addViolation();

            return;
        }
        foreach ($this->label as $value) {
            if (!\is_string($value) || 1 !== preg_match(self::LABEL_PATTERN, $value)) {
                $unknown();

                return;
            }
        }
        if (\count(array_unique($this->label)) > self::MAX_LABELS) {
            $context->buildViolation('Le filtre accepte 5 étiquettes au plus.')->atPath('label')->addViolation();
        }
    }

    /** À n'appeler qu'après validation. */
    public function pageNumber(): int
    {
        return \is_string($this->page) ? (int) $this->page : 1;
    }

    /**
     * Identifiants distincts, dans l'ordre reçu (CA158). À n'appeler qu'après validation.
     *
     * @return list<int>
     */
    public function labelIds(): array
    {
        if (!\is_array($this->label)) {
            return [];
        }

        return array_values(array_unique(array_map(static fn (mixed $v): int => (int) $v, $this->label)));
    }

    /** À n'appeler qu'après validation. */
    public function statusFilter(): ?TaskStatus
    {
        return \is_string($this->status) ? TaskStatus::from($this->status) : null;
    }
}
