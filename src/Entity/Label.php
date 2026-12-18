<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\LabelRepository;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(repositoryClass: LabelRepository::class)]
#[ORM\Table(name: 'label')]
#[ORM\UniqueConstraint(name: 'uniq_label_owner_key', columns: ['owner_id', 'name_key'])]
class Label
{
    public const MAX_PER_OWNER = 50;
    public const NAME_MAX = 30;

    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: 'integer', options: ['unsigned' => true])]
    private ?int $id = null;

    public function __construct(
        #[ORM\ManyToOne(targetEntity: User::class)]
        #[ORM\JoinColumn(name: 'owner_id', nullable: false, onDelete: 'CASCADE', options: ['unsigned' => true])]
        private User $owner,
        #[ORM\Column(length: 120)]
        private string $name,
        #[ORM\Column(name: 'name_key', length: 360, options: ['collation' => 'utf8mb4_bin'])]
        private string $nameKey,
    ) {
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getOwner(): User
    {
        return $this->owner;
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function getNameKey(): string
    {
        return $this->nameKey;
    }

    public function rename(string $name, string $key): static
    {
        $this->name = $name;
        $this->nameKey = $key;

        return $this;
    }
}
