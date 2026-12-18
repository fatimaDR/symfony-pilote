<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Component\Cache\Adapter\AdapterInterface;

/**
 * Le limiteur de connexion du pare-feu hache IP et e-mail avec kernel.secret,
 * pas avec container.build_hash (valeur non secrète présente dans le cache).
 */
final class LoginThrottlingTest extends ApiTestCase
{
    public function testThrottlingKeysAreHmacsWithKernelSecretNotBuildHash(): void
    {
        $this->jsonRequest('POST', '/api/login', ['email' => 'Alice@Example.test', 'password' => 'faux']);
        self::assertResponseStatusCodeSame(401);

        $container = static::getContainer();
        $pool = $container->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $pool);

        $secret = $container->getParameter('kernel.secret');
        $buildHash = $container->getParameter('container.build_hash');
        self::assertIsString($secret);
        self::assertIsString($buildHash);
        self::assertNotSame($secret, $buildHash);

        $hash = static fn (string $data, string $key): string => strtr(substr(base64_encode(hash_hmac('sha256', $data, $key, true)), 0, 8), '/+', '._');
        $stored = static fn (string $id): bool => $pool->hasItem(sha1($id));

        foreach ([
            'login_global-'.$hash('127.0.0.1', $secret),
            'login_local-'.$hash('alice@example.test-127.0.0.1', $secret),
        ] as $id) {
            self::assertTrue($stored($id), 'Compteur attendu avec la clé HMAC de kernel.secret : '.$id);
        }

        foreach ([
            'login_global-'.$hash('127.0.0.1', $buildHash),
            'login_local-'.$hash('alice@example.test-127.0.0.1', $buildHash),
        ] as $id) {
            self::assertFalse($stored($id), 'Aucun compteur ne doit utiliser container.build_hash.');
        }
    }
}
