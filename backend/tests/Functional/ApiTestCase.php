<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\Cache\Adapter\AdapterInterface;

/**
 * Base des tests d'API : base vidée avant chaque test (la cascade vide
 * jetons et tâches), requêtes JSON, jeton Bearer optionnel (tâche 3).
 */
abstract class ApiTestCase extends WebTestCase
{
    protected KernelBrowser $client;

    protected function setUp(): void
    {
        $this->client = static::createClient();
        $this->connection()->executeStatement('DELETE FROM app_user WHERE id > 0');

        // Les compteurs des limiteurs (connexion, inscription) ne doivent pas passer d'un test à l'autre.
        $limiterCache = static::getContainer()->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $limiterCache);
        $limiterCache->clear();
    }

    /** Crée un compte directement en base et renvoie un jeton valide obtenu par la vraie connexion. */
    protected function createUserAndToken(string $email = 'alice@example.test', string $password = 'mot-de-passe-solide'): string
    {
        $container = static::getContainer();
        $hasher = $container->get(\Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface::class);
        $user = new \App\Entity\User($email, '');
        $user->setPassword($hasher->hashPassword($user, $password));
        $em = $container->get(\Doctrine\ORM\EntityManagerInterface::class);
        $em->persist($user);
        $em->flush();

        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => $password]);
        $token = $this->responseData()['token'];
        self::assertIsString($token);

        return $token;
    }

    protected function connection(): Connection
    {
        return static::getContainer()->get(Connection::class);
    }

    /**
     * @param mixed                 $body    encodé en JSON, sauf si c'est une chaîne (envoyée telle quelle)
     * @param array<string, string> $headers en-têtes HTTP (ex. 'CONTENT_TYPE')
     */
    protected function jsonRequest(string $method, string $uri, mixed $body = null, ?string $token = null, array $headers = []): void
    {
        $server = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'] + [];
        if (null !== $token) {
            $server['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
        }
        $server = $headers + $server;

        $content = null === $body ? null : (\is_string($body) ? $body : json_encode($body, \JSON_THROW_ON_ERROR));
        $this->client->request($method, $uri, [], [], $server, $content);
    }

    /** @return array<string, mixed> */
    protected function responseData(): array
    {
        $data = json_decode($this->client->getResponse()->getContent() ?: '', true, 512, \JSON_THROW_ON_ERROR);
        self::assertIsArray($data);

        return $data;
    }

    /** @return list<string> chemins des violations de la dernière réponse 422 */
    protected function violationPaths(): array
    {
        $paths = array_map(static fn (array $v): string => $v['propertyPath'], $this->responseData()['violations'] ?? []);
        sort($paths);

        return $paths;
    }
}
