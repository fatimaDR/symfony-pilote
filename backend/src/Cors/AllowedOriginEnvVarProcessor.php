<?php

declare(strict_types=1);

namespace App\Cors;

use Symfony\Component\DependencyInjection\EnvVarProcessorInterface;

/**
 * Traite %env(cors_origin:NOM)% : rend la valeur seulement si c'est une origine exacte
 * (http ou https, un hôte, un port facultatif, rien d'autre), sinon CLOSED (ADR 007, CA199).
 * Fermé : on rend la sentinelle CLOSED (non vide, avec une espace, donc jamais une origine valide).
 * Elle n'est pas '' car Nelmio accepterait un en-tête « Origin: » vide face à une valeur vide.
 */
final readonly class AllowedOriginEnvVarProcessor implements EnvVarProcessorInterface
{
    public const string CLOSED = 'closed: no origin allowed';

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
        if ($scheme !== strtolower($scheme) || $host !== strtolower($host)) {
            return false;
        }
        $port = $parts['port'] ?? null;
        if (0 === $port || ('http' === $scheme && 80 === $port) || ('https' === $scheme && 443 === $port)) {
            return false;
        }
        $origin = $scheme.'://'.$host.(isset($parts['port']) ? ':'.$parts['port'] : '');

        return $origin === $value;
    }
}
