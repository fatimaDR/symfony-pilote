<?php

declare(strict_types=1);

namespace App\EventListener;

use App\Http\ProblemResponse;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\Security\Core\Exception\AccessDeniedException;
use Symfony\Component\Security\Core\Exception\AuthenticationException;

/**
 * Rend toutes les erreurs de /api en application/problem+json, sans trace.
 * Les exceptions de sécurité sont laissées au pare-feu (401/403).
 */
#[AsEventListener(event: 'kernel.exception', priority: 10)]
final readonly class ApiExceptionListener
{
    public function __construct(private LoggerInterface $logger)
    {
    }

    public function __invoke(ExceptionEvent $event): void
    {
        $path = $event->getRequest()->getPathInfo();
        if ('/api' !== $path && !str_starts_with($path, '/api/')) {
            return;
        }

        $throwable = $event->getThrowable();
        if ($this->find($throwable, AuthenticationException::class) || $this->find($throwable, AccessDeniedException::class)) {
            return;
        }

        $status = 500;
        $headers = [];
        if ($throwable instanceof HttpExceptionInterface) {
            $status = $throwable->getStatusCode();
            $headers = $throwable->getHeaders();
        }

        if ($status >= 500) {
            // Le logger par défaut de Symfony ignore le contexte : la cause va dans le texte.
            // Jamais le corps de la requête.
            $this->logger->error('Erreur interne sur une route de l\'API : {class}: {message} ({file}:{line})', [
                'class' => $throwable::class,
                'message' => $throwable->getMessage(),
                'file' => $throwable->getFile(),
                'line' => $throwable->getLine(),
                'exception' => $throwable,
            ]);
            $event->setResponse(new ProblemResponse(500));

            return;
        }

        $event->setResponse(new ProblemResponse($status, null, [], $headers));
    }

    /**
     * @template T of \Throwable
     *
     * @param class-string<T> $class
     *
     * @return T|null
     */
    private function find(\Throwable $throwable, string $class): ?\Throwable
    {
        for ($current = $throwable; null !== $current; $current = $current->getPrevious()) {
            if ($current instanceof $class) {
                return $current;
            }
        }

        return null;
    }
}
