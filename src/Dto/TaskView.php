<?php

declare(strict_types=1);

namespace App\Dto;

use App\Entity\Label;
use App\Entity\Task;

/** Représentation JSON d'une tâche : jamais l'entité brute, jamais le propriétaire. */
final readonly class TaskView implements \JsonSerializable
{
    /** @param list<array{id: int, name: string}> $labels */
    public function __construct(
        public ?int $id,
        public string $title,
        public ?string $description,
        public string $status,
        public string $priority,
        public ?string $dueDate,
        public array $labels = [],
    ) {
    }

    public static function fromTask(Task $task): self
    {
        // Tri par clé en PHP : le même ordre partout (création, lecture, liste, export), CA147.
        $labels = $task->getLabels()->toArray();
        usort($labels, static fn (Label $a, Label $b): int => [$a->getNameKey(), $a->getId()] <=> [$b->getNameKey(), $b->getId()]);

        return new self(
            $task->getId(),
            $task->getTitle(),
            $task->getDescription(),
            $task->getStatus()->value,
            $task->getPriority()->value,
            $task->getDueDate()?->format('Y-m-d'),
            array_map(static fn (Label $l): array => ['id' => (int) $l->getId(), 'name' => $l->getName()], $labels),
        );
    }

    /** @return array<string, mixed> */
    public function jsonSerialize(): array
    {
        return get_object_vars($this);
    }
}
