<?php

declare(strict_types=1);

namespace App\Dto;

use App\Entity\Task;

/** Représentation JSON d'une tâche : jamais l'entité brute, jamais le propriétaire. */
final readonly class TaskView implements \JsonSerializable
{
    public function __construct(
        public ?int $id,
        public string $title,
        public ?string $description,
        public string $status,
        public string $priority,
        public ?string $dueDate,
    ) {
    }

    public static function fromTask(Task $task): self
    {
        return new self(
            $task->getId(),
            $task->getTitle(),
            $task->getDescription(),
            $task->getStatus()->value,
            $task->getPriority()->value,
            $task->getDueDate()?->format('Y-m-d'),
        );
    }

    /** @return array<string, mixed> */
    public function jsonSerialize(): array
    {
        return get_object_vars($this);
    }
}
