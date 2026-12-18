<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\LabelInput;
use App\Dto\LabelView;
use App\Entity\User;
use App\Exception\AccountNoLongerExistsException;
use App\Exception\LabelAlreadyExistsException;
use App\Exception\LabelLimitReachedException;
use App\Http\JsonBodyReader;
use App\Http\ProblemResponse;
use App\Repository\LabelRepository;
use App\Security\AuthenticationFailureResponder;
use App\Service\LabelManager;
use App\Service\LabelNameNormalizer;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final readonly class LabelController
{
    public function __construct(
        private LabelRepository $labels,
        private LabelManager $manager,
        private LabelNameNormalizer $normalizer,
        private JsonBodyReader $body,
        private ValidatorInterface $validator,
        private UrlGeneratorInterface $urls,
        private AuthenticationFailureResponder $unauthenticated,
    ) {
    }

    #[Route('/api/labels', name: 'api_label_list', methods: ['GET'])]
    public function list(#[CurrentUser] User $user): Response
    {
        return new JsonResponse([
            'items' => array_map(LabelView::fromRow(...), $this->labels->findRowsByOwner($user)),
        ]);
    }

    #[Route('/api/labels', name: 'api_label_create', methods: ['POST'])]
    public function create(Request $request, #[CurrentUser] User $user): Response
    {
        $data = $this->body->read($request);
        if ($data instanceof ProblemResponse) {
            return $data;
        }

        $input = $this->input($data);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }
        \assert(\is_string($input->name));

        try {
            $label = $this->manager->create($user, $input->name);
        } catch (AccountNoLongerExistsException) {
            // Compte supprimé pendant la requête : même 401 que pour tout appelant non authentifié.
            return $this->unauthenticated->start($request);
        } catch (LabelLimitReachedException) {
            return $this->conflict('Vous avez atteint le maximum de 50 étiquettes.');
        } catch (LabelAlreadyExistsException) {
            return $this->conflict('Cette étiquette existe déjà.');
        }

        return new JsonResponse(
            new LabelView((int) $label->getId(), $label->getName(), 0),
            Response::HTTP_CREATED,
            ['Location' => $this->urls->generate('api_label_show', ['id' => $label->getId()])],
        );
    }

    /** Identifiant limité à 10 chiffres : plus long ou non numérique, la route ne correspond pas et c'est le même 404. */
    #[Route('/api/labels/{id}', name: 'api_label_show', requirements: ['id' => '\d{1,10}'], methods: ['GET'])]
    public function show(int $id, #[CurrentUser] User $user): Response
    {
        $row = $this->labels->findRowByIdAndOwner($id, $user);
        if (null === $row) {
            return new ProblemResponse(404);
        }

        return new JsonResponse(LabelView::fromRow($row));
    }

    #[Route('/api/labels/{id}', name: 'api_label_update', requirements: ['id' => '\d{1,10}'], methods: ['PATCH'])]
    public function update(int $id, Request $request, #[CurrentUser] User $user): Response
    {
        $data = $this->body->read($request);
        if ($data instanceof ProblemResponse) {
            return $data;
        }

        if (null === $this->labels->findRowByIdAndOwner($id, $user)) {
            return new ProblemResponse(404);
        }

        $input = $this->input($data);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }
        \assert(\is_string($input->name));

        try {
            $label = $this->manager->rename($id, $user, $input->name);
        } catch (LabelAlreadyExistsException) {
            return $this->conflict('Cette étiquette existe déjà.');
        }
        if (null === $label) {
            return new ProblemResponse(404);
        }

        $row = $this->labels->findRowByIdAndOwner($id, $user);
        if (null === $row) {
            return new ProblemResponse(404);
        }

        return new JsonResponse(LabelView::fromRow($row));
    }

    #[Route('/api/labels/{id}', name: 'api_label_delete', requirements: ['id' => '\d{1,10}'], methods: ['DELETE'])]
    public function delete(int $id, #[CurrentUser] User $user): Response
    {
        if (!$this->manager->delete($id, $user)) {
            return new ProblemResponse(404);
        }

        return new Response(null, Response::HTTP_NO_CONTENT);
    }

    /** Le nom est normalisé avant validation ; un champ qui n'est pas du texte est transmis tel quel. */
    private function input(\stdClass $data): LabelInput
    {
        $name = property_exists($data, 'name') ? $data->name : null;

        return new LabelInput(\is_string($name) ? $this->normalizer->display($name) : $name);
    }

    private function conflict(string $message): ProblemResponse
    {
        return new ProblemResponse(409, null, [['propertyPath' => 'name', 'title' => $message]]);
    }
}
