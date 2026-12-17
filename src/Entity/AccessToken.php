<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\AccessTokenRepository;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(repositoryClass: AccessTokenRepository::class)]
#[ORM\Table(name: 'access_token')]
#[ORM\UniqueConstraint(name: 'uniq_access_token_hash', columns: ['token_hash'])]
#[ORM\Index(name: 'idx_access_token_expires_at', columns: ['expires_at'])]
class AccessToken
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: 'integer', options: ['unsigned' => true])]
    private ?int $id = null;

    /**
     * @param string $tokenHash SHA-256 du jeton, en hexadécimal (64 caractères)
     * @param int    $expiresAt Expiration, en secondes Unix
     */
    public function __construct(
        #[ORM\ManyToOne(targetEntity: User::class)]
        #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE', options: ['unsigned' => true])]
        private User $user,
        #[ORM\Column(name: 'token_hash', length: 64, options: ['fixed' => true])]
        private string $tokenHash,
        #[ORM\Column(name: 'expires_at', type: 'integer', options: ['unsigned' => true])]
        private int $expiresAt,
    ) {
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getUser(): User
    {
        return $this->user;
    }

    public function getTokenHash(): string
    {
        return $this->tokenHash;
    }

    public function getExpiresAt(): int
    {
        return $this->expiresAt;
    }
}
