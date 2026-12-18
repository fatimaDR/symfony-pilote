<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Http\ClientIpKey;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Cache\Adapter\AdapterInterface;
use Symfony\Component\RateLimiter\Policy\Window;
use Symfony\Component\RateLimiter\Storage\CacheStorage;

/**
 * Inscription (CA1, CA2, CA3) et limitation des tentatives (CA30 à CA36).
 */
final class RegisterTest extends ApiTestCase
{
    private const PASSWORD = 'mot-de-passe-solide';

    private function register(mixed $body): void
    {
        $this->jsonRequest('POST', '/api/register', $body);
    }

    public function testRegistrationCreatesAccountWithoutLeakingPassword(): void
    {
        $this->register(['email' => 'Alice@Example.TEST', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(201);
        $content = (string) $this->client->getResponse()->getContent();
        self::assertSame(['email', 'id'], $this->sortedKeys());
        self::assertSame('alice@example.test', $this->responseData()['email']);
        self::assertStringNotContainsString(self::PASSWORD, $content);
        self::assertStringNotContainsString('password', $content);

        $stored = $this->connection()->fetchOne('SELECT password FROM app_user WHERE email = ?', ['alice@example.test']);
        self::assertIsString($stored);
        self::assertNotSame(self::PASSWORD, $stored);
        self::assertStringNotContainsString($stored, $content);
    }

    /** @return list<string> */
    private function sortedKeys(): array
    {
        $keys = array_keys($this->responseData());
        sort($keys);

        return $keys;
    }

    public function testDuplicateEmailIsRefusedEvenWithDifferentCase(): void
    {
        $this->register(['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(201);

        $this->register(['email' => 'ALICE@example.test', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(422);
        self::assertResponseHeaderSame('Content-Type', 'application/problem+json');
        self::assertSame(['email'], $this->violationPaths());
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));
    }

    public function testRegistrationStillWorksAfterDuplicateInTheSameKernel(): void
    {
        // Sans redémarrage du noyau : l'EntityManager fermé par le doublon doit être remplacé.
        $this->client->disableReboot();
        $this->register(['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        $this->register(['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(422);

        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(201);
    }

    public function testSeveralInvalidFieldsGiveSeveralViolations(): void
    {
        $this->register(['email' => 'pas-un-email', 'password' => 'court']);

        self::assertResponseStatusCodeSame(422);
        self::assertSame(['email', 'password'], $this->violationPaths());
    }

    /** @return iterable<string, array{mixed, list<string>}> */
    public static function invalidBodies(): iterable
    {
        yield 'objet vide' => [[], ['email', 'password']];
        yield 'champs absents' => [new \stdClass(), ['email', 'password']];
        yield 'mauvais types' => [['email' => 123, 'password' => ['a']], ['email', 'password']];
        yield 'null' => [['email' => null, 'password' => null], ['email', 'password']];
        yield 'mot de passe absent' => [['email' => 'alice@example.test'], ['password']];
        yield 'e-mail absent' => [['password' => 'mot-de-passe-solide'], ['email']];
        yield 'mot de passe de 11 caractères' => [['email' => 'a@example.test', 'password' => str_repeat('a', 11)], ['password']];
        yield 'mot de passe trop long' => [['email' => 'a@example.test', 'password' => str_repeat('a', 73)], ['password']];
        yield 'mot de passe multi-octets trop long' => [['email' => 'a@example.test', 'password' => str_repeat('é', 40)], ['password']];
        yield 'e-mail de 181 caractères' => [['email' => str_repeat('a', 169).'@example.com', 'password' => 'mot-de-passe-solide'], ['email']];
        yield 'espaces autour de l\'e-mail' => [['email' => ' alice@example.test ', 'password' => 'mot-de-passe-solide'], ['email']];
        yield 'saut de ligne final' => [['email' => "alice@example.test\n", 'password' => 'mot-de-passe-solide'], ['email']];
    }

    /**
     * @param list<string> $expected
     */
    #[DataProvider('invalidBodies')]
    public function testInvalidBodyIsRefusedWithEveryFaultyField(mixed $body, array $expected): void
    {
        $this->register(\is_array($body) && [] === $body ? '{}' : $body);

        self::assertResponseStatusCodeSame(422);
        self::assertSame($expected, $this->violationPaths());
        self::assertSame(0, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));
    }

    public function testBoundaryLengthsAreAccepted(): void
    {
        $email = str_repeat('a', 64).'@'.str_repeat('b', 63).'.'.str_repeat('c', 46).'.test'; // 180 caractères
        self::assertSame(180, \strlen($email));

        $this->register(['email' => $email, 'password' => str_repeat('p', 72)]);

        self::assertResponseStatusCodeSame(201);
    }

    #[DataProvider('nonObjectBodies')]
    public function testJsonWhichIsNotAnObjectIsRefusedWith400(string $raw): void
    {
        $this->register($raw);

        self::assertResponseStatusCodeSame(400);
        self::assertResponseHeaderSame('Content-Type', 'application/problem+json');
    }

    /** @return iterable<string, array{string}> */
    public static function nonObjectBodies(): iterable
    {
        yield 'illisible' => ['{"email": '];
        yield 'vide' => [''];
        yield 'liste' => ['[]'];
        yield 'liste non vide' => ['["a","b"]'];
        yield 'chaîne' => ['"texte"'];
        yield 'nombre' => ['42'];
        yield 'null' => ['null'];
        yield 'booléen' => ['true'];
    }

    public function testNonJsonContentTypeIsRefusedWith415(): void
    {
        $this->jsonRequest('POST', '/api/register', 'email=a@example.test', null, ['CONTENT_TYPE' => 'application/x-www-form-urlencoded']);

        self::assertResponseStatusCodeSame(415);
        self::assertResponseHeaderSame('Content-Type', 'application/problem+json');
    }

    /** Cinq tentatives mêlant 201, 400, 415 et 422 (donnée invalide et e-mail déjà utilisé). */
    private function exhaustAttempts(string $remoteAddr = '127.0.0.1'): void
    {
        $server = ['REMOTE_ADDR' => $remoteAddr];
        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD], null, $server);
        self::assertResponseStatusCodeSame(201);
        $this->jsonRequest('POST', '/api/register', '{"email": ', null, $server);
        self::assertResponseStatusCodeSame(400);
        $this->jsonRequest('POST', '/api/register', 'email=a@example.test', null, ['CONTENT_TYPE' => 'application/x-www-form-urlencoded'] + $server);
        self::assertResponseStatusCodeSame(415);
        $this->jsonRequest('POST', '/api/register', ['email' => 'pas-un-email', 'password' => 'court'], null, $server);
        self::assertResponseStatusCodeSame(422);
        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD], null, $server);
        self::assertResponseStatusCodeSame(422);
    }

    /** @return array<string, string> */
    private function blockedFingerprint(): array
    {
        $response = $this->client->getResponse();

        return [
            'status' => (string) $response->getStatusCode(),
            'body' => (string) $response->getContent(),
            'type' => (string) $response->headers->get('Content-Type'),
            'cache' => (string) $response->headers->get('Cache-Control'),
        ];
    }

    private function assertBlocked(): void
    {
        self::assertResponseStatusCodeSame(429);
        self::assertResponseHeaderSame('Content-Type', 'application/problem+json');
        self::assertResponseHeaderSame('Cache-Control', 'no-store, private');
        $retryAfter = $this->client->getResponse()->headers->get('Retry-After');
        self::assertMatchesRegularExpression('/^\d+$/', (string) $retryAfter);
        self::assertGreaterThanOrEqual(1, (int) $retryAfter);
        // 3601 possible : le limiteur arrondit à la seconde supérieure pour ne jamais annoncer un délai trop court.
        self::assertLessThanOrEqual(3601, (int) $retryAfter);
    }

    public function testFirstAttemptsOfAnOriginAreAccepted(): void
    {
        $this->register(['email' => 'alice@example.test', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(201);
    }

    public function testSixthAttemptIsRefusedEvenWhenValidAndCreatesNoAccount(): void
    {
        $this->exhaustAttempts();
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));

        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);

        $this->assertBlocked();
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM app_user'));
        self::assertFalse($this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', ['bob@example.test']));
    }

    public function testBlockedOriginGetsTheSameAnswerForInvalidDuplicateAndValidData(): void
    {
        $this->exhaustAttempts();

        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);
        $valid = $this->blockedFingerprint();
        $this->register(['email' => 'pas-un-email', 'password' => 'court']);
        $invalid = $this->blockedFingerprint();
        $this->register(['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        $duplicate = $this->blockedFingerprint();
        $this->register('{"email": ');
        $unreadable = $this->blockedFingerprint();

        self::assertSame('429', $valid['status']);
        self::assertSame($valid, $invalid);
        self::assertSame($valid, $duplicate);
        self::assertSame($valid, $unreadable);
        self::assertStringNotContainsString('violations', $valid['body']);
        self::assertStringNotContainsString('alice', $valid['body']);
    }

    public function testAnotherOriginIsNotAffectedByABlockedOne(): void
    {
        $this->exhaustAttempts();
        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);
        $this->assertBlocked();

        $this->jsonRequest('POST', '/api/register', ['email' => 'carol@example.test', 'password' => self::PASSWORD], null, ['REMOTE_ADDR' => '203.0.113.7']);

        self::assertResponseStatusCodeSame(201);
    }

    public function testForgedForwardedForHeaderDoesNotChangeTheOrigin(): void
    {
        $this->exhaustAttempts();

        $this->jsonRequest('POST', '/api/register', ['email' => 'bob@example.test', 'password' => self::PASSWORD], null, ['HTTP_X_FORWARDED_FOR' => '198.51.100.99']);

        $this->assertBlocked();
    }

    public function testLoginAndTasksStayAvailableWhileOriginIsBlocked(): void
    {
        $this->exhaustAttempts();
        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);
        $this->assertBlocked();

        $this->jsonRequest('POST', '/api/login', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(200);
        $token = (string) $this->responseData()['token'];

        $this->jsonRequest('GET', '/api/tasks', null, $token);
        self::assertResponseStatusCodeSame(200);
    }

    public function testOriginCanRegisterAgainOnceTheWindowHasElapsed(): void
    {
        $this->exhaustAttempts();
        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);
        $this->assertBlocked();

        // Simule plus d'une heure écoulée : fenêtre pleine, datée d'il y a 3601 secondes.
        $cache = static::getContainer()->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $cache);
        $started = microtime(true) - 3601;
        $window = new Window('registration-'.$this->ipKey('127.0.0.1'), 3600, 5, $started);
        $window->add(5, $started);
        (new CacheStorage($cache))->save($window);

        $this->register(['email' => 'bob@example.test', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(201);
    }

    private function ipKey(string $ip): string
    {
        $service = static::getContainer()->get(ClientIpKey::class);
        self::assertInstanceOf(ClientIpKey::class, $service);

        return $service->for($ip);
    }

    public function testLimiterStorageNeverContainsTheClearIp(): void
    {
        $ip = '203.0.113.77';
        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD], null, ['REMOTE_ADDR' => $ip]);
        self::assertResponseStatusCodeSame(201);

        $cache = static::getContainer()->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $cache);
        $window = (new CacheStorage($cache))->fetch('registration-'.$this->ipKey($ip));
        self::assertInstanceOf(Window::class, $window, 'Le compteur est stocké sous la clé hachée.');
        self::assertStringNotContainsString($ip, $window->getId());
        self::assertMatchesRegularExpression('/^registration-[0-9a-f]{64}$/', $window->getId());

        // Connexions réussie et ratée, depuis la même IP, avec un e-mail en casse mixte.
        $email = 'Alice@Example.TEST';
        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => self::PASSWORD], null, ['REMOTE_ADDR' => $ip]);
        self::assertResponseStatusCodeSame(200);
        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => 'mauvais-mot-de-passe-2'], null, ['REMOTE_ADDR' => $ip]);
        self::assertResponseStatusCodeSame(401);

        // Stockage réel : aucun fichier des pools de cache, dans kernel.share_dir (nom ou contenu) ne contient l'IP ni l'e-mail.
        $dir = static::getContainer()->getParameter('kernel.share_dir').'/pools';
        self::assertDirectoryExists($dir);
        $files = 0;
        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS)) as $file) {
            if (!$file->isFile()) {
                continue;
            }
            ++$files;
            $haystack = $file->getPathname().(string) file_get_contents($file->getPathname());
            foreach ([$ip, $email, strtolower($email)] as $needle) {
                self::assertStringNotContainsString($needle, $haystack, $file->getPathname());
            }
        }
        self::assertGreaterThan(0, $files, 'Au moins un fichier de pool doit être lu.');
    }

    public function testTwoIpsHaveSeparateCounters(): void
    {
        self::assertNotSame($this->ipKey('203.0.113.1'), $this->ipKey('203.0.113.2'));
        self::assertSame($this->ipKey('203.0.113.1'), $this->ipKey('203.0.113.1'));

        $this->exhaustAttempts('203.0.113.1');
        $this->jsonRequest('POST', '/api/register', ['email' => 'bob@example.test', 'password' => self::PASSWORD], null, ['REMOTE_ADDR' => '203.0.113.1']);
        $this->assertBlocked();

        $this->jsonRequest('POST', '/api/register', ['email' => 'bob@example.test', 'password' => self::PASSWORD], null, ['REMOTE_ADDR' => '203.0.113.2']);
        self::assertResponseStatusCodeSame(201);
    }
}
