<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Clé de limiteur dérivée d'une adresse IP : empreinte HMAC, jamais l'adresse lisible (CA120).
 */
final readonly class ClientIpKey
{
    private const MIN_SECRET_BYTES = 32;

    public function __construct(
        #[Autowire('%kernel.secret%')]
        private string $secret,
    ) {
        if (\strlen($secret) < self::MIN_SECRET_BYTES) {
            throw new \InvalidArgumentException(sprintf('Le secret de l\'application (APP_SECRET) doit faire au moins %d octets pour dériver les clés de limitation.', self::MIN_SECRET_BYTES));
        }
    }

    public function for(?string $ip): string
    {
        return hash_hmac('sha256', (string) $ip, $this->secret);
    }
}
