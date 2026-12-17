<?php

declare(strict_types=1);

namespace App\Security;

use App\Http\ProblemResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Core\Exception\TooManyLoginAttemptsAuthenticationException;
use Symfony\Component\Security\Http\Authentication\AuthenticationFailureHandlerInterface;
use Symfony\Component\Security\Http\EntryPoint\AuthenticationEntryPointInterface;

/**
 * Réponse unique des échecs d'authentification : le corps et les en-têtes ne
 * dépendent jamais de la cause (compte inconnu, mauvais mot de passe, jeton
 * absent, inconnu, mal formé ou expiré). Seule la limitation donne un 429.
 */
final readonly class AuthenticationFailureResponder implements AuthenticationFailureHandlerInterface, AuthenticationEntryPointInterface
{
    public function onAuthenticationFailure(Request $request, AuthenticationException $exception): Response
    {
        return $this->build($exception);
    }

    public function start(Request $request, ?AuthenticationException $authException = null): Response
    {
        return $this->build($authException);
    }

    private function build(?AuthenticationException $exception): Response
    {
        if ($exception instanceof TooManyLoginAttemptsAuthenticationException) {
            $minutes = (int) ($exception->getMessageData()['%minutes%'] ?? 0);

            return new ProblemResponse(429, null, [], [
                'Retry-After' => (string) (max(1, $minutes) * 60),
                'Cache-Control' => 'no-store',
            ]);
        }

        return new ProblemResponse(401, null, [], [
            'WWW-Authenticate' => 'Bearer',
            'Cache-Control' => 'no-store',
        ]);
    }
}
