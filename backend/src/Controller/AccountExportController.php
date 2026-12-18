<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\TaskView;
use App\Entity\User;
use App\Http\ProblemResponse;
use App\Repository\LabelRepository;
use App\Repository\TaskRepository;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

final readonly class AccountExportController
{
    public function __construct(
        private TaskRepository $tasks,
        private LabelRepository $labels,
        private RateLimiterFactoryInterface $accountExportLimiter,
    ) {
    }

    /** Exporte le compte du jeton (jamais un autre) ; rien n'est lu dans la requête ; le pare-feu a déjà refusé tout jeton invalide. */
    #[Route('/api/account/export', name: 'api_account_export', methods: ['GET'])]
    public function __invoke(#[CurrentUser] User $user): Response
    {
        \assert(null !== $user->getId());

        $limit = $this->accountExportLimiter->create((string) $user->getId())->consume();
        if (!$limit->isAccepted()) {
            $retryAfter = max(1, $limit->getRetryAfter()->getTimestamp() - time());

            return new ProblemResponse(429, null, [], [
                'Retry-After' => (string) $retryAfter,
                'Cache-Control' => 'no-store',
            ]);
        }

        $response = new JsonResponse([
            'exportedAt' => (new \DateTimeImmutable())->format(\DATE_ATOM),
            'account' => ['email' => $user->getEmail()],
            'labels' => array_map(
                static fn (array $row): array => ['id' => $row['id'], 'name' => $row['name']],
                $this->labels->findRowsByOwner($user),
            ),
            'tasks' => array_map(TaskView::fromTask(...), $this->tasks->findAllByOwner($user)),
        ]);
        $response->setEncodingOptions(\JSON_UNESCAPED_UNICODE | \JSON_UNESCAPED_SLASHES | \JSON_PRETTY_PRINT);
        $response->headers->set('Content-Type', 'application/json; charset=UTF-8');
        $response->headers->set('Content-Disposition', 'attachment; filename="mes-donnees.json"');
        $response->headers->set('Cache-Control', 'no-store');
        $response->headers->set('X-Content-Type-Options', 'nosniff');

        return $response;
    }
}
