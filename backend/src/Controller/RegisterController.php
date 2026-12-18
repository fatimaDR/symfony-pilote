<?php

declare(strict_types=1);

namespace App\Controller;

use App\Dto\RegisterInput;
use App\Exception\EmailAlreadyUsedException;
use App\Http\ClientIpKey;
use App\Http\JsonBodyReader;
use App\Http\ProblemResponse;
use App\Service\UserRegistrar;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final readonly class RegisterController
{
    public function __construct(
        private ValidatorInterface $validator,
        private UserRegistrar $registrar,
        private JsonBodyReader $body,
        private RateLimiterFactoryInterface $registrationLimiter,
        private ClientIpKey $ipKey,
    ) {
    }

    #[Route('/api/register', name: 'api_register', methods: ['POST'])]
    public function __invoke(Request $request): Response
    {
        // Avant toute lecture du corps : chaque tentative compte, et une origine bloquée n'apprend rien.
        $limit = $this->registrationLimiter->create($this->ipKey->for($request->getClientIp()))->consume();
        if (!$limit->isAccepted()) {
            $retryAfter = max(1, $limit->getRetryAfter()->getTimestamp() - time());

            return new ProblemResponse(429, null, [], [
                'Retry-After' => (string) $retryAfter,
                'Cache-Control' => 'no-store',
            ]);
        }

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
