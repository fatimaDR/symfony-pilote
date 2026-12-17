<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\TaskListQuery;
use App\Dto\TaskView;
use App\Entity\User;
use App\Http\ProblemResponse;
use App\Repository\TaskRepository;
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
        private ValidatorInterface $validator,
    ) {
    }

    #[Route('/api/tasks', name: 'api_task_list', methods: ['GET'])]
    public function list(Request $request, #[CurrentUser] User $user): Response
    {
        // all() et non get() : page[]=1 doit arriver tel quel pour être refusé en 422.
        $params = $request->query->all();
        $query = new TaskListQuery($params['page'] ?? null, $params['status'] ?? null);
        $violations = $this->validator->validate($query);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }

        $page = $query->pageNumber();
        $status = $query->statusFilter();
        $items = array_map(
            TaskView::fromTask(...),
            $this->tasks->findPageByOwner($user, $status, $page),
        );

        return new JsonResponse([
            'items' => $items,
            'page' => $page,
            'perPage' => TaskRepository::PER_PAGE,
            'total' => $this->tasks->countByOwner($user, $status),
        ]);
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
