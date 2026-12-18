<?php

declare(strict_types=1);

namespace App\Dto;

/** Représentation JSON d'une étiquette : jamais l'entité, jamais le propriétaire ni la clé. */
final readonly class LabelView implements \JsonSerializable
{
    public function __construct(
        public int $id,
        public string $name,
        public int $taskCount,
    ) {
    }

    /** @param array{id: int, name: string, taskCount: int} $row */
    public static function fromRow(array $row): self
    {
        return new self($row['id'], $row['name'], $row['taskCount']);
    }

    /** @return array<string, mixed> */
    public function jsonSerialize(): array
    {
        return get_object_vars($this);
    }
}
