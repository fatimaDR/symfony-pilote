<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\AccountDeletionInput;
use App\Entity\User;
use App\Http\JsonBodyReader;
use App\Http\ProblemResponse;
use App\Repository\UserRepository;
use Doctrine\DBAL\Exception\RetryableException;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final readonly class AccountDeletionController
{
    public function __construct(
        private ValidatorInterface $validator,
        private JsonBodyReader $body,
        private UserPasswordHasherInterface $hasher,
        private UserRepository $users,
        private RateLimiterFactoryInterface $accountDeletionLimiter,
    ) {
    }

    /** Supprime le compte du jeton (jamais un autre) ; le pare-feu a déjà refusé tout jeton invalide. */
    #[Route('/api/account/delete', name: 'api_account_delete', methods: ['POST'])]
    public function __invoke(Request $request, #[CurrentUser] User $user): Response
    {
        $data = $this->body->read($request);
        if ($data instanceof ProblemResponse) {
            return $data;
        }

        $input = new AccountDeletionInput($data->password ?? null);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }

        \assert(\is_string($input->password) && null !== $user->getId());

        // Avant la vérification : toute tentative au corps valide compte, clé = identifiant du compte.
        $limiter = $this->accountDeletionLimiter->create((string) $user->getId());
        $limit = $limiter->consume();
        if (!$limit->isAccepted()) {
            $retryAfter = max(1, $limit->getRetryAfter()->getTimestamp() - time());

            return new ProblemResponse(429, null, [], [
                'Retry-After' => (string) $retryAfter,
                'Cache-Control' => 'no-store',
            ]);
        }

        if (!$this->hasher->isPasswordValid($user, $input->password)) {
            return new ProblemResponse(403, 'Mot de passe incorrect.');
        }

        try {
            $this->users->deleteById($user->getId());
        } catch (RetryableException) {
            // Conflit de verrous (ex. interblocage MySQL 1213) : l'instruction a été annulée, un seul nouvel essai.
            $this->users->deleteById($user->getId());
        }
        $limiter->reset();

        return new Response(null, Response::HTTP_NO_CONTENT);
    }
}
