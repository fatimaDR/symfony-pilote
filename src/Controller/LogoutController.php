<?php

declare(strict_types=1);

namespace App\Controller;

use App\Http\ProblemResponse;
use App\Repository\AccessTokenRepository;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\AccessToken\AccessTokenExtractorInterface;

final readonly class LogoutController
{
    public function __construct(
        private AccessTokenRepository $tokens,
        #[Autowire(service: 'security.access_token_extractor.header')]
        private AccessTokenExtractorInterface $extractor,
    ) {
    }

    /** Ferme uniquement le jeton présenté ; le pare-feu a déjà refusé tout jeton invalide. */
    #[Route('/api/logout', name: 'api_logout', methods: ['POST'])]
    public function __invoke(Request $request): Response
    {
        $token = $this->extractor->extractAccessToken($request);
        if (null === $token) {
            return new ProblemResponse(401);
        }

        $this->tokens->deleteByHash(hash('sha256', $token));

        return new Response(null, Response::HTTP_NO_CONTENT);
    }
}
