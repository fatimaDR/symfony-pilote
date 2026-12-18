<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\TaskView;
use App\Entity\User;
use App\Exception\AccountNoLongerExistsException;
use App\Exception\TaskNoLongerExistsException;
use App\Exception\UnknownLabelException;
use App\Http\JsonBodyReader;
use App\Http\ProblemResponse;
use App\Repository\TaskRepository;
use App\Security\AuthenticationFailureResponder;
use App\Service\TaskInputReader;
use App\Service\TaskManager;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final readonly class TaskWriteController
{
    public function __construct(
        private TaskRepository $tasks,
        private TaskManager $manager,
        private TaskInputReader $inputs,
        private JsonBodyReader $body,
        private ValidatorInterface $validator,
        private UrlGeneratorInterface $urls,
        private AuthenticationFailureResponder $unauthenticated,
    ) {
    }

    #[Route('/api/tasks', name: 'api_task_create', methods: ['POST'])]
    public function create(Request $request, #[CurrentUser] User $user): Response
    {
        $data = $this->body->read($request);
        if ($data instanceof ProblemResponse) {
            return $data;
        }

        $input = $this->inputs->forCreation($data);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }

        try {
            $task = $this->manager->create($user, $input);
        } catch (AccountNoLongerExistsException) {
            // Compte supprimé pendant la requête : même 401 que pour tout appelant non authentifié.
            return $this->unauthenticated->start($request);
        } catch (UnknownLabelException) {
            return self::unknownLabel();
        }

        return new JsonResponse(
            TaskView::fromTask($task),
            Response::HTTP_CREATED,
            ['Location' => $this->urls->generate('api_task_show', ['id' => $task->getId()])],
        );
    }

    #[Route('/api/tasks/{id}', name: 'api_task_update', requirements: ['id' => '\d{1,10}'], methods: ['PATCH'])]
    public function update(int $id, Request $request, #[CurrentUser] User $user): Response
    {
        $data = $this->body->read($request);
        if ($data instanceof ProblemResponse) {
            return $data;
        }

        $task = $this->tasks->findOneByIdAndOwner($id, $user);
        if (null === $task) {
            return new ProblemResponse(404);
        }

        $input = $this->inputs->forUpdate($data, $task);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }

        try {
            $task = $this->manager->update($task, $input);
        } catch (UnknownLabelException) {
            return self::unknownLabel();
        } catch (TaskNoLongerExistsException) {
            return new ProblemResponse(404);
        }

        return new JsonResponse(TaskView::fromTask($task));
    }

    #[Route('/api/tasks/{id}', name: 'api_task_delete', requirements: ['id' => '\d{1,10}'], methods: ['DELETE'])]
    public function delete(int $id, #[CurrentUser] User $user): Response
    {
        $task = $this->tasks->findOneByIdAndOwner($id, $user);
        if (null === $task) {
            return new ProblemResponse(404);
        }

        $this->manager->delete($task);

        return new Response(null, Response::HTTP_NO_CONTENT);
    }

    /** Même réponse pour une étiquette inexistante, supprimée ou d'autrui (CA154). */
    private static function unknownLabel(): ProblemResponse
    {
        return new ProblemResponse(422, null, [['propertyPath' => 'labelIds', 'title' => 'Étiquette inconnue.']]);
    }
}
