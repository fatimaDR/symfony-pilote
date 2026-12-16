<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\RegisterInput;
use App\Exception\EmailAlreadyUsedException;
use App\Http\ProblemResponse;
use App\Service\UserRegistrar;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final readonly class RegisterController
{
    public function __construct(
        private ValidatorInterface $validator,
        private UserRegistrar $registrar,
    ) {
    }

    #[Route('/api/register', name: 'api_register', methods: ['POST'])]
    public function __invoke(Request $request): Response
    {
        if ('json' !== $request->getContentTypeFormat()) {
            return new ProblemResponse(415);
        }

        // Décodage manuel : un corps non objet (liste, chaîne, nombre) donne 400, jamais 500.
        try {
            $data = json_decode($request->getContent(), false, 16, \JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return new ProblemResponse(400);
        }
        if (!$data instanceof \stdClass) {
            return new ProblemResponse(400, 'Le corps de la requête doit être un objet JSON.');
        }

        $input = new RegisterInput($data->email ?? null, $data->password ?? null);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            return ProblemResponse::fromViolations($violations);
        }

        \assert(\is_string($input->email) && \is_string($input->password));

        try {
            $user = $this->registrar->register($input->email, $input->password);
        } catch (EmailAlreadyUsedException) {
            return new ProblemResponse(422, null, [
                ['propertyPath' => 'email', 'title' => 'Cet e-mail est déjà utilisé.'],
            ]);
        }

        return new JsonResponse(['id' => $user->getId(), 'email' => $user->getEmail()], Response::HTTP_CREATED);
    }
}
