<?php

declare(strict_types=1);

namespace App\Cors;

use Symfony\Component\DependencyInjection\EnvVarProcessorInterface;

/**
 * Traite %env(cors_origin:NOM)% : rend la valeur seulement si c'est une origine exacte
 * (http ou https, un hôte, un port facultatif, rien d'autre), sinon '' (ADR 007, CA199).
 * '' ne peut égaler aucun en-tête Origin : CORS reste fermé.
 */
final readonly class AllowedOriginEnvVarProcessor implements EnvVarProcessorInterface
{
    private const string CLOSED = '';

    public function getEnv(string $prefix, string $name, \Closure $getEnv): string
    {
        try {
            $value = $getEnv($name);
        } catch (\Throwable) {
            return self::CLOSED;
        }

        return \is_string($value) && self::isExactOrigin($value) ? $value : self::CLOSED;
    }

    public static function getProvidedTypes(): array
    {
        return ['cors_origin' => 'string'];
    }

    private static function isExactOrigin(string $value): bool
    {
        if ('' === $value || 1 === preg_match('/[^\x21-\x7e]/', $value)) {
            return false;
        }
        $parts = parse_url($value);
        if (false === $parts || !isset($parts['scheme'], $parts['host'])) {
            return false;
        }
        $scheme = $parts['scheme'];
        if ('http' !== $scheme && 'https' !== $scheme) {
            return false;
        }
        foreach (['user', 'pass', 'path', 'query', 'fragment'] as $forbidden) {
            if (isset($parts[$forbidden])) {
                return false;
            }
        }
        $host = $parts['host'];
        if (1 !== preg_match('/^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)$/i', $host)) {
            return false;
        }
        $origin = $scheme.'://'.$host.(isset($parts['port']) ? ':'.$parts['port'] : '');

        return $origin === $value;
    }
}
