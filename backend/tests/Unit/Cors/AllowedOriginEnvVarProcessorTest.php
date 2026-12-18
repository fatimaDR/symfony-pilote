<?php

declare(strict_types=1);

namespace App\Tests\Unit\Cors;

use App\Cors\AllowedOriginEnvVarProcessor;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Exception\EnvNotFoundException;

/**
 * CA199 : seule une origine exacte passe ; tout le reste donne '' (fermé par défaut).
 */
final class AllowedOriginEnvVarProcessorTest extends TestCase
{
    private function process(mixed $raw): string
    {
        return (new AllowedOriginEnvVarProcessor())->getEnv('cors_origin', 'CORS_ALLOW_ORIGIN', static fn (): mixed => $raw);
    }

    /** @return iterable<string, array{string}> */
    public static function validOrigins(): iterable
    {
        yield 'dev' => ['http://127.0.0.1:5173'];
        yield 'https sans port' => ['https://app.example.com'];
        yield 'localhost' => ['http://localhost:5173'];
        yield 'ipv6' => ['http://[::1]:5173'];
        yield 'port 443 en http' => ['http://example.com:443'];
        yield 'port 80 en https' => ['https://example.com:80'];
    }

    #[DataProvider('validOrigins')]
    public function testExactOriginIsKept(string $origin): void
    {
        self::assertSame($origin, $this->process($origin));
    }

    /** @return iterable<string, array{mixed}> */
    public static function refusedValues(): iterable
    {
        yield 'vide' => [''];
        yield 'étoile' => ['*'];
        yield 'null' => ['null'];
        yield 'null PHP' => [null];
        yield 'liste' => ['http://a.test,http://b.test'];
        yield 'liste avec espace' => ['http://a.test http://b.test'];
        yield 'regex' => ['^https?://(localhost|127\.0\.0\.1)(:[0-9]+)?$'];
        yield 'joker' => ['http://*.example.com'];
        yield 'sans schéma' => ['localhost:5173'];
        yield 'schéma inconnu' => ['ftp://example.com'];
        yield 'barre finale' => ['http://127.0.0.1:5173/'];
        yield 'chemin' => ['http://127.0.0.1:5173/app'];
        yield 'requête' => ['http://127.0.0.1:5173?a=1'];
        yield 'fragment' => ['http://127.0.0.1:5173#x'];
        yield 'identifiants' => ['http://user:pass@127.0.0.1:5173'];
        yield 'sans hôte' => ['http://'];
        yield 'espace final' => ['http://127.0.0.1:5173 '];
        yield 'saut de ligne' => ["http://127.0.0.1:5173\n"];
        yield 'schéma en majuscules' => ['HTTP://127.0.0.1:5173'];
        yield 'hôte en majuscules' => ['http://LOCALHOST:5173'];
        yield 'port 80 explicite' => ['http://example.com:80'];
        yield 'port 443 explicite' => ['https://example.com:443'];
        yield 'port 0' => ['http://127.0.0.1:0'];
    }

    #[DataProvider('refusedValues')]
    public function testEverythingElseGivesAValueNoOriginCanEqual(mixed $raw): void
    {
        self::assertSame(AllowedOriginEnvVarProcessor::CLOSED, $this->process($raw));
    }

    public function testMissingVariableIsClosed(): void
    {
        $processor = new AllowedOriginEnvVarProcessor();

        $value = $processor->getEnv('cors_origin', 'CORS_ALLOW_ORIGIN', static function (): never {
            throw new EnvNotFoundException('absente');
        });

        self::assertSame(AllowedOriginEnvVarProcessor::CLOSED, $value);
    }

    public function testProvidedTypes(): void
    {
        self::assertSame(['cors_origin' => 'string'], AllowedOriginEnvVarProcessor::getProvidedTypes());
    }
}
