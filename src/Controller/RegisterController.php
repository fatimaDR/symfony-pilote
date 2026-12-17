<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\RegisterInput;
use App\Exception\EmailAlreadyUsedException;
use App\Http\JsonBodyReader;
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
        private JsonBodyReader $body,
    ) {
    }

    #[Route('/api/register', name: 'api_register', methods: ['POST'])]
    public function __invoke(Request $request): Response
    {
        $data = $this->body->read($request);
        if ($data instanceof ProblemResponse) {
            return $data;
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
