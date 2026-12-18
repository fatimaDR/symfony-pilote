<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * CA193 à CA200 : CORS de /api, une seule origine exacte, fermé par défaut (ADR 007).
 */
final class CorsTest extends ApiTestCase
{
    private const string ORIGIN = 'http://127.0.0.1:5173';
    private const string PASSWORD = 'mot-de-passe-solide';

    private mixed $savedEnv = null;
    private mixed $savedServer = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->savedEnv = $_ENV['CORS_ALLOW_ORIGIN'] ?? null;
        $this->savedServer = $_SERVER['CORS_ALLOW_ORIGIN'] ?? null;
        $this->configureOrigin(self::ORIGIN);
    }

    protected function tearDown(): void
    {
        foreach (['_ENV' => $this->savedEnv, '_SERVER' => $this->savedServer] as $name => $value) {
            if (null === $value) {
                unset($GLOBALS[$name]['CORS_ALLOW_ORIGIN']);
            } else {
                $GLOBALS[$name]['CORS_ALLOW_ORIGIN'] = $value;
            }
        }
        parent::tearDown();
    }

    /** Change la valeur lue par le processeur, puis repart d'un noyau neuf (essai 7). */
    private function configureOrigin(string $value): void
    {
        $_ENV['CORS_ALLOW_ORIGIN'] = $value;
        $_SERVER['CORS_ALLOW_ORIGIN'] = $value;
        self::ensureKernelShutdown();
        $this->client = static::createClient();
    }

    private function header(string $name): ?string
    {
        return $this->client->getResponse()->headers->get($name);
    }

    private function assertAllowedOrigin(): void
    {
        self::assertSame(self::ORIGIN, $this->header('Access-Control-Allow-Origin'));
        self::assertContains('Origin', $this->client->getResponse()->getVary());
        self::assertNull($this->header('Access-Control-Allow-Credentials'));
        self::assertSame('retry-after', strtolower((string) $this->header('Access-Control-Expose-Headers')));
    }

    private function assertNoCorsHeader(): void
    {
        foreach ($this->client->getResponse()->headers->keys() as $name) {
            self::assertStringStartsNotWith('access-control-allow-', $name);
        }
    }

    /** @param array<string, string> $extra */
    private function preflight(string $uri, string $method = 'POST', string $origin = self::ORIGIN, array $extra = []): void
    {
        $this->client->request('OPTIONS', $uri, [], [], [
            'HTTP_ORIGIN' => $origin,
            'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => $method,
            'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization, content-type',
        ] + $extra);
    }

    /** @param array<string, string> $headers */
    private function call(string $method, string $uri, mixed $body = null, ?string $token = null, array $headers = []): void
    {
        $this->jsonRequest($method, $uri, $body, $token, ['HTTP_ORIGIN' => self::ORIGIN] + $headers);
    }

    /** @return array<string, int> */
    private function rowCounts(): array
    {
        $counts = [];
        foreach (['app_user', 'access_token', 'task', 'label'] as $table) {
            $counts[$table] = (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM '.$table);
        }

        return $counts;
    }

    public function testAllowedOriginOn200(): void
    {
        $token = $this->createUserAndToken();

        $this->call('GET', '/api/tasks', null, $token);

        self::assertResponseStatusCodeSame(200);
        $this->assertAllowedOrigin();
    }

    public function testAllowedOriginOn401(): void
    {
        $this->call('GET', '/api/tasks');

        self::assertResponseStatusCodeSame(401);
        $this->assertAllowedOrigin();
    }

    public function testAllowedOriginOn404(): void
    {
        $token = $this->createUserAndToken();

        $this->call('GET', '/api/tasks/999999', null, $token);

        self::assertResponseStatusCodeSame(404);
        $this->assertAllowedOrigin();
    }

    public function testAllowedOriginOn409(): void
    {
        $token = $this->createUserAndToken();
        $this->call('POST', '/api/labels', ['name' => 'Maison'], $token);
        self::assertResponseStatusCodeSame(201);

        $this->call('POST', '/api/labels', ['name' => 'Maison'], $token);

        self::assertResponseStatusCodeSame(409);
        $this->assertAllowedOrigin();
    }

    public function testAllowedOriginOn422(): void
    {
        $token = $this->createUserAndToken();

        $this->call('POST', '/api/tasks', ['title' => ''], $token);

        self::assertResponseStatusCodeSame(422);
        $this->assertAllowedOrigin();
    }

    public function testAllowedOriginOn429(): void
    {
        for ($i = 0; $i < 6; ++$i) {
            $this->call('POST', '/api/register', ['email' => 'pas-un-email', 'password' => 'court']);
        }

        self::assertResponseStatusCodeSame(429);
        self::assertNotNull($this->header('Retry-After'));
        $this->assertAllowedOrigin();
    }

    public function testAllowedOriginOn500RaisedAfterTheCorsListener(): void
    {
        $this->client->disableReboot();
        static::getContainer()->get('event_dispatcher')->addListener(
            KernelEvents::REQUEST,
            static function (): never {
                throw new \RuntimeException('panne simulée');
            },
            100,
        );

        $this->call('POST', '/api/register', ['email' => 'a@example.test', 'password' => self::PASSWORD]);

        self::assertResponseStatusCodeSame(500);
        $this->assertAllowedOrigin();
    }

    public function testSameResponseWithoutOriginHasNoCorsHeader(): void
    {
        $this->jsonRequest('GET', '/api/tasks');

        self::assertResponseStatusCodeSame(401);
        $this->assertNoCorsHeader();
    }

    /** @return iterable<string, array{string, string}> */
    public static function preflightTargets(): iterable
    {
        yield 'inscription' => ['/api/register', 'POST'];
        yield 'connexion' => ['/api/login', 'POST'];
        yield 'liste des tâches sans jeton' => ['/api/tasks', 'GET'];
        yield 'création de tâche' => ['/api/tasks', 'POST'];
        yield 'modification' => ['/api/tasks/12', 'PATCH'];
        yield 'suppression' => ['/api/tasks/12', 'DELETE'];
        yield 'suppression de compte' => ['/api/account/delete', 'POST'];
        yield 'export' => ['/api/account/export', 'GET'];
    }

    #[DataProvider('preflightTargets')]
    public function testPreflightIsAllowedWithoutTokenWithEmptyBody(string $uri, string $method): void
    {
        $this->preflight($uri, $method);

        $status = $this->client->getResponse()->getStatusCode();
        self::assertGreaterThanOrEqual(200, $status);
        self::assertLessThan(300, $status);
        self::assertSame('', (string) $this->client->getResponse()->getContent());
        self::assertSame(self::ORIGIN, $this->header('Access-Control-Allow-Origin'));
        $methods = array_map('trim', explode(',', (string) $this->header('Access-Control-Allow-Methods')));
        self::assertContains($method, $methods);
        self::assertSame(['GET', 'POST', 'PATCH', 'DELETE'], $methods);
        self::assertEqualsCanonicalizing(['authorization', 'content-type'], array_map('trim', explode(',', (string) $this->header('Access-Control-Allow-Headers'))));
        self::assertSame('600', $this->header('Access-Control-Max-Age'));
        self::assertNull($this->header('Access-Control-Allow-Credentials'));
        self::assertStringContainsString('Origin', (string) $this->header('Vary'));
    }

    public function testPreflightConsumesNoLimiterReachesNoControllerAndWritesNothing(): void
    {
        // Compte et jeton AVANT les préflights : les limites se comptent par compte ou par identifiant.
        $this->client->disableReboot();
        $token = $this->createUserAndToken('bob@example.test');
        $auth = ['HTTP_AUTHORIZATION' => 'Bearer '.$token];
        $loginBody = json_encode(['email' => 'bob@example.test', 'password' => 'faux-mot-de-passe'], \JSON_THROW_ON_ERROR);
        $before = $this->rowCounts();

        $controllerCalls = 0;
        static::getContainer()->get('event_dispatcher')->addListener(
            KernelEvents::CONTROLLER,
            static function () use (&$controllerCalls): void {
                ++$controllerCalls;
            },
        );

        $targets = [
            ['/api/register', 'POST', null],
            ['/api/login', 'POST', $loginBody],
            ['/api/account/delete', 'POST', json_encode(['password' => 'faux'], \JSON_THROW_ON_ERROR)],
            ['/api/account/export', 'GET', null],
        ];
        foreach ($targets as [$uri, $method, $body]) {
            for ($i = 0; $i < 12; ++$i) {
                $this->client->request('OPTIONS', $uri, [], [], [
                    'HTTP_ORIGIN' => self::ORIGIN,
                    'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => $method,
                    'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization, content-type',
                    'CONTENT_TYPE' => 'application/json',
                ] + $auth, $body);
                self::assertResponseIsSuccessful();
                self::assertSame(self::ORIGIN, $this->header('Access-Control-Allow-Origin'));
            }
        }

        self::assertSame(0, $controllerCalls, 'Un préflight autorisé ne doit atteindre aucun contrôleur.');
        self::assertSame($before, $this->rowCounts());

        // Export : cinq demandes par heure et par compte, intactes après les préflights.
        for ($i = 0; $i < 5; ++$i) {
            $this->call('GET', '/api/account/export', null, $token);
            self::assertResponseStatusCodeSame(200);
        }
        $this->call('GET', '/api/account/export', null, $token);
        self::assertResponseStatusCodeSame(429);

        // Suppression : cinq essais par minute et par compte, au mauvais mot de passe.
        for ($i = 0; $i < 5; ++$i) {
            $this->call('POST', '/api/account/delete', ['password' => 'faux'], $token);
            self::assertResponseStatusCodeSame(403);
        }
        $this->call('POST', '/api/account/delete', ['password' => 'faux'], $token);
        self::assertResponseStatusCodeSame(429);

        // Connexion : cinq essais par identifiant et par réseau passent sans 429, le sixième est bloqué.
        for ($i = 0; $i < 5; ++$i) {
            $this->call('POST', '/api/login', ['email' => 'bob@example.test', 'password' => 'faux-mot-de-passe']);
            self::assertResponseStatusCodeSame(401);
        }
        $this->call('POST', '/api/login', ['email' => 'bob@example.test', 'password' => 'faux-mot-de-passe']);
        self::assertResponseStatusCodeSame(429);

        // Inscription : cinq tentatives par heure, aucune consommée par les préflights.
        for ($i = 0; $i < 5; ++$i) {
            $this->call('POST', '/api/register', ['email' => 'pas-un-email', 'password' => 'court']);
            self::assertResponseStatusCodeSame(422);
        }
        $this->call('POST', '/api/register', ['email' => 'pas-un-email', 'password' => 'court']);
        self::assertResponseStatusCodeSame(429);
    }

    /** @return iterable<string, array{string}> */
    public static function refusedOrigins(): iterable
    {
        yield 'autre port' => ['http://127.0.0.1:5174'];
        yield 'localhost' => ['http://localhost:5173'];
        yield 'null' => ['null'];
        yield 'https' => ['https://127.0.0.1:5173'];
        yield 'autre hôte' => ['http://exemple.test'];
    }

    #[DataProvider('refusedOrigins')]
    public function testRefusedOriginGetsNoAllowHeaderOnPreflightAndKeepsTheAccessRule(string $origin): void
    {
        $this->preflight('/api/tasks', 'GET', $origin);
        $this->assertNoCorsHeader();

        $this->jsonRequest('GET', '/api/tasks', null, null, ['HTTP_ORIGIN' => $origin]);
        self::assertResponseStatusCodeSame(401);
        $this->assertNoCorsHeader();
    }

    #[DataProvider('refusedOrigins')]
    public function testRefusedOriginGetsNoAllowHeaderOnARealCall(string $origin): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('GET', '/api/tasks', null, $token, ['HTTP_ORIGIN' => $origin]);

        self::assertResponseStatusCodeSame(200);
        $this->assertNoCorsHeader();
    }

    /** @return iterable<string, array{string}> */
    public static function closedConfigurations(): iterable
    {
        yield 'vide' => [''];
        yield 'étoile' => ['*'];
        yield 'barre finale' => ['http://127.0.0.1:5173/'];
        yield 'liste' => ['http://127.0.0.1:5173,http://localhost:5173'];
        yield 'regex' => ['^https?://(localhost|127\.0\.0\.1)(:[0-9]+)?$'];
    }

    #[DataProvider('closedConfigurations')]
    public function testInvalidConfigurationClosesCorsEvenForTheMatchingOrigin(string $value): void
    {
        $this->configureOrigin($value);

        $this->preflight('/api/tasks', 'GET');
        $this->assertNoCorsHeader();

        $this->call('GET', '/api/tasks');
        self::assertResponseStatusCodeSame(401);
        $this->assertNoCorsHeader();
    }

    public function testEmptyOriginHeaderIsRefusedWhenConfigurationIsOpen(): void
    {
        $token = $this->createUserAndToken();

        $this->preflight('/api/tasks', 'GET', '');
        $this->assertNoCorsHeader();

        $this->jsonRequest('GET', '/api/tasks', null, $token, ['HTTP_ORIGIN' => '']);
        self::assertResponseStatusCodeSame(200);
        $this->assertNoCorsHeader();
    }

    #[DataProvider('closedConfigurations')]
    public function testEmptyOriginHeaderIsRefusedWhenConfigurationIsClosed(string $value): void
    {
        $this->configureOrigin($value);

        $this->preflight('/api/tasks', 'GET', '');
        $this->assertNoCorsHeader();

        $this->jsonRequest('GET', '/api/tasks', null, null, ['HTTP_ORIGIN' => '']);
        self::assertResponseStatusCodeSame(401);
        $this->assertNoCorsHeader();
    }

    public function testClosedSentinelSentAsOriginIsRefusedWhenConfigurationIsClosed(): void
    {
        $this->configureOrigin('*');
        $sentinel = \App\Cors\AllowedOriginEnvVarProcessor::CLOSED;

        $this->preflight('/api/tasks', 'GET', $sentinel);
        $this->assertNoCorsHeader();

        $this->jsonRequest('GET', '/api/tasks', null, null, ['HTTP_ORIGIN' => $sentinel]);
        self::assertResponseStatusCodeSame(401);
        $this->assertNoCorsHeader();
    }

    public function testCorsDoesNotApplyOutsideApi(): void
    {
        $this->client->request('GET', '/hors-api', [], [], ['HTTP_ORIGIN' => self::ORIGIN]);

        self::assertResponseStatusCodeSame(404);
        $this->assertNoCorsHeader();
    }
}
