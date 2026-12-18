<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\EventListener\ApiExceptionListener;
use PHPUnit\Framework\Attributes\DataProvider;
use Psr\Log\AbstractLogger;
use Psr\Log\LogLevel;
use Symfony\Component\HttpKernel\Log\Logger;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;
use Symfony\Component\HttpKernel\HttpKernelInterface;
use Symfony\Component\HttpKernel\KernelEvents;
use Symfony\Component\Security\Core\Exception\AccessDeniedException;

/**
 * Format des erreurs de /api : problem+json, sans trace ni classe PHP.
 */
final class ApiErrorTest extends ApiTestCase
{
    private function assertCleanProblem(int $status): string
    {
        $response = $this->client->getResponse();
        self::assertSame($status, $response->getStatusCode());
        self::assertSame('application/problem+json', $response->headers->get('Content-Type'));
        $data = $this->responseData();
        $content = json_encode($data, \JSON_UNESCAPED_UNICODE | \JSON_UNESCAPED_SLASHES | \JSON_THROW_ON_ERROR);
        foreach (['type', 'title', 'status', 'detail'] as $key) {
            self::assertArrayHasKey($key, $data);
        }
        self::assertSame($status, $data['status']);
        foreach (['trace', 'exception', 'class', '\\', '.php', 'Symfony', 'Doctrine'] as $forbidden) {
            self::assertStringNotContainsString($forbidden, $content);
        }

        return $content;
    }

    public function testUnknownApiRouteGivesProblemJson404WhateverTheAcceptHeaderWithoutToken(): void
    {
        foreach (['application/json', 'text/html', '*/*'] as $accept) {
            $this->jsonRequest('GET', '/api/inconnu', null, null, ['HTTP_ACCEPT' => $accept]);
            $this->assertCleanProblem(404);
        }
    }

    public function testUnknownApiRouteGives404WithToken(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('GET', '/api/inconnu', null, $token);

        $this->assertCleanProblem(404);
    }

    public function testWrongMethodGives405WithAllowHeader(): void
    {
        $this->jsonRequest('GET', '/api/register');

        $this->assertCleanProblem(405);
        self::assertResponseHasHeader('Allow');
    }

    /** @return iterable<string, array{string}> */
    public static function formerPageAddresses(): iterable
    {
        foreach (['/', '/connexion', '/inscription', '/taches', '/taches/nouvelle', '/taches/12', '/compte', '/etiquettes', '/donnees-personnelles'] as $path) {
            yield $path => [$path];
        }
    }

    #[DataProvider('formerPageAddresses')]
    public function testFormerPageAddressesAnswer404WithoutAnyPage(string $path): void
    {
        $this->client->request('GET', $path);

        self::assertResponseStatusCodeSame(404);
        self::assertStringNotContainsString('<div id="root">', (string) $this->client->getResponse()->getContent());
    }

    public function testRoutesOutsideApiAreNotHandledByTheListener(): void
    {
        $this->client->request('GET', '/hors-api');

        self::assertResponseStatusCodeSame(404);
        self::assertNotSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
    }

    public function testUnexpectedErrorGives500WithoutLeakAndIsReal(): void
    {
        $this->client->disableReboot();
        $secret = 'SECRET-INTERNE-42';
        static::getContainer()->get('event_dispatcher')->addListener(
            KernelEvents::REQUEST,
            static function () use ($secret): never {
                throw new \RuntimeException($secret);
            },
            1000,
        );

        $this->jsonRequest('POST', '/api/register', ['email' => 'a@example.test', 'password' => 'mot-de-passe-solide']);

        $content = $this->assertCleanProblem(500);
        self::assertStringNotContainsString($secret, $content);
    }

    public function testInternalErrorIsLogged(): void
    {
        $logger = new class extends AbstractLogger {
            /** @var list<array{mixed, string|\Stringable, array<mixed>}> */
            public array $records = [];

            public function log(mixed $level, string|\Stringable $message, array $context = []): void
            {
                $this->records[] = [$level, $message, $context];
            }
        };
        $error = new \RuntimeException('détail interne');
        $event = new ExceptionEvent(static::bootKernel(), Request::create('/api/tasks'), HttpKernelInterface::MAIN_REQUEST, $error);

        (new ApiExceptionListener($logger))($event);

        self::assertSame(500, $event->getResponse()?->getStatusCode());
        self::assertCount(1, $logger->records);
        self::assertSame('error', $logger->records[0][0]);
        self::assertSame(\RuntimeException::class, $logger->records[0][2]['class']);
        self::assertSame(0, $logger->records[0][2]['code']);
        self::assertArrayNotHasKey('exception', $logger->records[0][2]);
        self::assertArrayNotHasKey('message', $logger->records[0][2]);
        self::assertStringContainsString('{class}', (string) $logger->records[0][1]);
        self::assertStringNotContainsString('détail interne', (string) $logger->records[0][1].json_encode($logger->records[0][2], \JSON_UNESCAPED_UNICODE));
        self::assertStringNotContainsString('détail interne', (string) $event->getResponse()->getContent());
    }

    public function testLoggedLineWrittenBySymfonyLoggerContainsTheClassButNeitherTheMessageNorTheBody(): void
    {
        $stream = fopen('php://memory', 'w+');
        self::assertIsResource($stream);
        $logger = new Logger(LogLevel::DEBUG, $stream);
        $error = new \RuntimeException('cause-precise-42', 1062);
        $request = Request::create('/api/tasks', 'POST', [], [], [], [], '{"title":"CORPS-SECRET-77"}');
        $event = new ExceptionEvent(static::bootKernel(), $request, HttpKernelInterface::MAIN_REQUEST, $error);

        (new ApiExceptionListener($logger))($event);

        rewind($stream);
        $line = (string) stream_get_contents($stream);
        self::assertStringContainsString('RuntimeException', $line);
        self::assertStringContainsString('(code 1062)', $line);
        self::assertStringNotContainsString('cause-precise-42', $line);
        self::assertStringContainsString(basename(__FILE__).':'.$error->getLine(), $line);
        self::assertStringNotContainsString('CORPS-SECRET-77', $line);
        self::assertStringNotContainsString('{class}', $line);
    }

    public function testWrongMethodOnTasksGives405WithAllowHeaderWithToken(): void
    {
        $token = $this->createUserAndToken();

        $this->jsonRequest('PUT', '/api/tasks', null, $token);

        $this->assertCleanProblem(405);
        $allow = (string) $this->client->getResponse()->headers->get('Allow');
        self::assertStringContainsString('GET', $allow);
        self::assertStringContainsString('POST', $allow);
    }

    public function testSecurityExceptionsAreLeftToTheFirewall(): void
    {
        $logger = new class extends AbstractLogger {
            public function log(mixed $level, string|\Stringable $message, array $context = []): void
            {
            }
        };
        $event = new ExceptionEvent(static::bootKernel(), Request::create('/api/tasks'), HttpKernelInterface::MAIN_REQUEST, new AccessDeniedException());

        (new ApiExceptionListener($logger))($event);

        self::assertNull($event->getResponse());
    }

    public function testHeadersOfHttpExceptionsAreKept(): void
    {
        $logger = new class extends AbstractLogger {
            public function log(mixed $level, string|\Stringable $message, array $context = []): void
            {
            }
        };
        $event = new ExceptionEvent(static::bootKernel(), Request::create('/api/login'), HttpKernelInterface::MAIN_REQUEST, new TooManyRequestsHttpException(30));

        (new ApiExceptionListener($logger))($event);

        self::assertSame(429, $event->getResponse()?->getStatusCode());
        self::assertSame('30', $event->getResponse()->headers->get('Retry-After'));
    }
}
