<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Clé de limiteur dérivée d'une adresse IP : empreinte HMAC, jamais l'adresse lisible (CA120).
 */
final readonly class ClientIpKey
{
    public function __construct(
        #[Autowire('%kernel.secret%')]
        private string $secret,
    ) {
    }

    public function for(?string $ip): string
    {
        return hash_hmac('sha256', (string) $ip, $this->secret);
    }
}
