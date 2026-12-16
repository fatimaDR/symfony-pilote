<?php

declare(strict_types=1);

namespace App\Security;

use App\Repository\AccessTokenRepository;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Le pare-feu ne s'exécute pas quand le routeur échoue : sans ce garde, une
 * route /api inexistante répondrait 404 à un client non connecté. Ici, une
 * route non trouvée (ou à mauvaise méthode) sous /api exige aussi un jeton
 * valide ; sinon c'est le même 401 que partout. Inscription et connexion
 * restent publiques (leur 405 ne dépend pas du jeton).
 */
#[AsEventListener(event: 'kernel.exception', priority: 20)]
final readonly class UnmatchedApiRouteGuard
{
    public function __construct(
        private AccessTokenRepository $tokens,
        private AuthenticationFailureResponder $responder,
    ) {
    }

    public function __invoke(ExceptionEvent $event): void
    {
        $request = $event->getRequest();
        $path = $request->getPathInfo();
        if ('/api' !== $path && !str_starts_with($path, '/api/')) {
            return;
        }
        if (1 === preg_match('#^/api/(register|login)$#', $path)) {
            return;
        }

        $throwable = $event->getThrowable();
        if (!$throwable instanceof NotFoundHttpException && !$throwable instanceof MethodNotAllowedHttpException) {
            return;
        }
        // Route trouvée : le pare-feu a déjà fait son travail.
        if ($request->attributes->has('_route')) {
            return;
        }

        $header = (string) $request->headers->get('Authorization', '');
        if (1 === preg_match('/^Bearer\s+([a-zA-Z0-9\-_\+~\/\.]+=*)$/', $header, $matches)
            && null !== $this->tokens->findValidByHash(hash('sha256', $matches[1]), time())) {
            return;
        }

        $event->setResponse($this->responder->start($request));
    }
}
