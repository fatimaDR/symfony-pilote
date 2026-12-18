<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\TaskListQuery;
use App\Dto\TaskView;
use App\Entity\User;
use App\Http\ProblemResponse;
use App\Repository\LabelRepository;
use App\Repository\TaskRepository;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final readonly class TaskReadController
{
    public function __construct(
        private TaskRepository $tasks,
        private LabelRepository $labels,
        private ValidatorInterface $validator,
    ) {
    }

    #[Route('/api/tasks', name: 'api_task_list', methods: ['GET'])]
    public function list(Request $request, #[CurrentUser] User $user): Response
    {
        // all() et non get() : page[]=1 doit arriver tel quel pour être refusé en 422.
        $params = $request->query->all();
        $query = new TaskListQuery($params['page'] ?? null, $params['status'] ?? null, self::labelValues($request, $params));
        $violations = $this->validator->validate($query);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }

        $page = $query->pageNumber();
        $status = $query->statusFilter();
        $labelIds = $query->labelIds();
        // Étiquette inexistante, supprimée ou d'autrui : la même 422 que pour une valeur mal formée (CA161).
        if ($this->labels->countOwnedAmong($user, $labelIds) !== \count($labelIds)) {
            return new ProblemResponse(422, null, [['propertyPath' => 'label', 'title' => 'Étiquette inconnue.']]);
        }

        $items = array_map(
            TaskView::fromTask(...),
            $this->tasks->findPageByOwner($user, $status, $page, $labelIds),
        );

        return new JsonResponse([
            'items' => $items,
            'page' => $page,
            'perPage' => TaskRepository::PER_PAGE,
            'total' => $this->tasks->countByOwner($user, $status, $labelIds),
        ]);
    }

    /**
     * PHP ne garde que la dernière valeur de `label=1&label=2` : on relit la chaîne brute avec
     * HeaderUtils (ADR 006, essai 4). `label[]=…` est refusé : la valeur devient un tableau imbriqué, invalide.
     *
     * @param array<array-key, mixed> $params
     *
     * @return list<mixed>|null
     */
    private static function labelValues(Request $request, array $params): ?array
    {
        $raw = HeaderUtils::parseQuery($request->server->getString('QUERY_STRING'), true);
        if (isset($params['label']) && \is_array($params['label']) || \array_key_exists('label[]', $raw)) {
            return [[]];
        }

        if (!\array_key_exists('label', $raw)) {
            return null;
        }

        return array_values((array) $raw['label']);
    }

    /** Identifiant limité à 10 chiffres : plus long, la route ne correspond pas et c'est le même 404. */
    #[Route('/api/tasks/{id}', name: 'api_task_show', requirements: ['id' => '\d{1,10}'], methods: ['GET'])]
    public function show(int $id, #[CurrentUser] User $user): Response
    {
        $task = $this->tasks->findOneByIdAndOwner($id, $user);
        if (null === $task) {
            return new ProblemResponse(404);
        }

        return new JsonResponse(TaskView::fromTask($task));
    }
}
