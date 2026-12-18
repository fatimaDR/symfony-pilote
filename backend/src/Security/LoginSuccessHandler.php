<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\AccessToken;
use App\Entity\User;
use App\Repository\AccessTokenRepository;
use Doctrine\DBAL\Exception\RetryableException;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Http\Authentication\AuthenticationSuccessHandlerInterface;

/**
 * Crée un jeton de 32 octets aléatoires, n'en garde que le SHA-256 et
 * le renvoie une seule fois. Supprime au passage les jetons expirés.
 */
final readonly class LoginSuccessHandler implements AuthenticationSuccessHandlerInterface
{
    public const LIFETIME = 3600;

    public function __construct(
        private EntityManagerInterface $entityManager,
        private AccessTokenRepository $tokens,
    ) {
    }

    public function onAuthenticationSuccess(Request $request, TokenInterface $token): Response
    {
        $user = $token->getUser();
        if (!$user instanceof User) {
            throw new \LogicException('Utilisateur inattendu après une connexion réussie.');
        }

        $now = time();
        try {
            $this->tokens->deleteExpired($now);
        } catch (RetryableException) {
            // Simple ménage, en conflit de verrous avec une suppression de compte : la prochaine connexion le refera.
        }

        $plain = bin2hex(random_bytes(32));
        $this->entityManager->persist(new AccessToken($user, hash('sha256', $plain), $now + self::LIFETIME));
        $this->entityManager->flush();

        return new JsonResponse(
            ['token' => $plain, 'tokenType' => 'Bearer', 'expiresIn' => self::LIFETIME],
            Response::HTTP_OK,
            ['Cache-Control' => 'no-store', 'Pragma' => 'no-cache'],
        );
    }
}
