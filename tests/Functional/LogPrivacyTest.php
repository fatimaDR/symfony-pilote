<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\EventListener\ApiExceptionListener;
use Psr\Log\AbstractLogger;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\HttpKernelInterface;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Journaux sans donnée personnelle (CA119, ADR 005) : après des parcours réels,
 * var/log/test.log (niveau debug) ne contient ni e-mail, ni mot de passe, ni jeton, ni titre, ni IP.
 */
final class LogPrivacyTest extends ApiTestCase
{
    private const EMAIL = 'repere.journal@example.com';
    private const PASSWORD = 'mot-de-passe-long-1';
    private const WRONG_PASSWORD = 'mauvais-mot-de-passe-2';
    private const TITLE = 'TITRE-REPERE-JOURNAL-31';
    private const IP = '203.0.113.77';
    private const LABEL = 'ETIQUETTE-REPERE-JOURNAL-47';
    private const LEAK = 'fuite.sql@example.com';

    private string $logFile;

    protected function setUp(): void
    {
        parent::setUp();
        $this->logFile = static::getContainer()->getParameter('kernel.logs_dir').'/test.log';
        file_put_contents($this->logFile, '');
    }

    private function log(): string
    {
        clearstatcache(true, $this->logFile);

        return (string) file_get_contents($this->logFile);
    }

    private function call(string $method, string $uri, mixed $body = null, ?string $token = null): void
    {
        $this->jsonRequest($method, $uri, $body, $token, ['REMOTE_ADDR' => self::IP]);
    }

    /** Répète la requête jusqu'au 429 (10 essais au plus) ; échoue si le refus n'arrive jamais. */
    private function assertRefusedWith429(callable $attempt): void
    {
        for ($i = 0; $i < 10; ++$i) {
            $attempt($i);
            if (429 === $this->client->getResponse()->getStatusCode()) {
                self::assertResponseStatusCodeSame(429);

                return;
            }
        }
        self::fail('Aucun 429 après 10 essais.');
    }

    public function testRealJourneyWritesNoPersonalDataInTheLog(): void
    {
        $this->client->disableReboot();
        $throw = false;
        static::getContainer()->get('event_dispatcher')->addListener(
            KernelEvents::REQUEST,
            static function () use (&$throw): void {
                if ($throw) {
                    throw new \RuntimeException(sprintf("SQLSTATE[23000]: Duplicate entry '%s' for key 'email'", self::LEAK));
                }
            },
            1000,
        );

        $this->call('POST', '/api/register', ['email' => self::EMAIL, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(201);
        $this->call('POST', '/api/register', ['email' => self::EMAIL, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(422);
        $this->call('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::WRONG_PASSWORD]);
        self::assertResponseStatusCodeSame(401);
        $this->call('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(200);
        $token = $this->responseData()['token'];
        self::assertIsString($token);

        $this->call('POST', '/api/tasks', ['title' => self::TITLE], $token);
        self::assertResponseStatusCodeSame(201);
        $id = $this->responseData()['id'];
        $this->call('GET', '/api/tasks', null, $token);
        self::assertResponseStatusCodeSame(200);
        $this->call('GET', '/api/tasks');
        self::assertResponseStatusCodeSame(401);
        $this->call('GET', '/api/account/export', null, $token);
        self::assertResponseStatusCodeSame(200);
        $this->call('GET', '/api/account/export');
        self::assertResponseStatusCodeSame(401);

        // CA184 : 409 (doublon), 422 (nom vide), 404 (inconnue), tous avec le nom repère.
        $this->call('POST', '/api/labels', ['name' => self::LABEL], $token);
        self::assertResponseStatusCodeSame(201);
        $labelId = $this->responseData()['id'];
        $this->call('POST', '/api/labels', ['name' => strtolower(self::LABEL)], $token);
        self::assertResponseStatusCodeSame(409);
        $this->call('POST', '/api/tasks', ['title' => self::TITLE, 'labelIds' => [$labelId + 1000]], $token);
        self::assertResponseStatusCodeSame(422);
        $this->call('PATCH', '/api/labels/'.($labelId + 1000), ['name' => self::LABEL], $token);
        self::assertResponseStatusCodeSame(404);
        $this->call('POST', '/api/labels', ['name' => self::LABEL."\t"], $token);
        self::assertResponseStatusCodeSame(422);

        $throw = true;
        $this->call('PATCH', '/api/labels/'.$labelId, ['name' => self::LABEL.'-2'], $token);
        self::assertResponseStatusCodeSame(500);
        $this->call('GET', '/api/tasks', null, $token);
        $throw = false;
        self::assertResponseStatusCodeSame(500);

        $this->call('DELETE', '/api/tasks/'.$id, null, $token);
        self::assertResponseStatusCodeSame(204);
        $this->call('POST', '/api/account/delete', ['password' => self::WRONG_PASSWORD], $token);
        self::assertResponseStatusCodeSame(403);
        $this->call('POST', '/api/account/delete', ['password' => self::PASSWORD], $token);
        self::assertResponseStatusCodeSame(204);

        // Connexions ratées avec l'e-mail repère jusqu'au refus (5 par minute), puis inscriptions depuis l'IP repère.
        $this->assertRefusedWith429(fn (int $i) => $this->call('POST', '/api/login', ['email' => self::EMAIL, 'password' => self::WRONG_PASSWORD]));
        $this->assertRefusedWith429(fn (int $i) => $this->call('POST', '/api/register', ['email' => 'autre'.$i.'@example.test', 'password' => self::PASSWORD]));

        $log = $this->log();
        // Le fichier est vidé dans setUp() : seules les lignes écrites pendant ce test sont lues.
        self::assertSame(2, substr_count($log, 'Erreur interne sur une route'), 'Une ligne par 500 simulée (essai 5).');
        // Sans cette ligne, le test passerait à vide.
        self::assertStringContainsString('Erreur interne sur une route de l\'API : RuntimeException', $log);
        foreach ([self::LABEL, strtolower(self::LABEL), self::EMAIL, self::LEAK, 'example.com', self::PASSWORD, self::WRONG_PASSWORD, $token, self::TITLE, self::IP, 'Duplicate entry', 'SQLSTATE'] as $marker) {
            self::assertStringNotContainsString($marker, $log, sprintf('Le journal contient "%s".', $marker));
        }
    }

    public function testListenerLogsClassCodeAndPlaceButNeitherMessageNorException(): void
    {
        $logger = new class extends AbstractLogger {
            /** @var list<array{mixed, string, array<mixed>}> */
            public array $records = [];

            public function log(mixed $level, string|\Stringable $message, array $context = []): void
            {
                $this->records[] = [$level, (string) $message, $context];
            }
        };
        $error = new \RuntimeException(sprintf("Duplicate entry '%s'", self::LEAK), 1062);
        $event = new ExceptionEvent(static::bootKernel(), Request::create('/api/tasks'), HttpKernelInterface::MAIN_REQUEST, $error);

        (new ApiExceptionListener($logger))($event);

        self::assertSame(500, $event->getResponse()?->getStatusCode());
        self::assertCount(1, $logger->records);
        [$level, $message, $context] = $logger->records[0];
        self::assertSame('error', $level);
        self::assertSame(['class', 'code', 'file', 'line'], array_keys($context));
        self::assertSame(\RuntimeException::class, $context['class']);
        self::assertSame(1062, $context['code']);
        self::assertStringNotContainsString(self::LEAK, $message.json_encode($context));
    }
}
