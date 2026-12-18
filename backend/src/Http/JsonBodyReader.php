<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\HttpFoundation\Request;

/**
 * Lit le corps JSON d'une requête : un objet, sinon une réponse d'erreur prête à renvoyer
 * (415 si ce n'est pas du JSON, 400 si illisible ou si ce n'est pas un objet). Jamais 500.
 */
final readonly class JsonBodyReader
{
    public function read(Request $request): \stdClass|ProblemResponse
    {
        if ('json' !== $request->getContentTypeFormat()) {
            return new ProblemResponse(415);
        }

        try {
            $data = json_decode($request->getContent(), false, 16, \JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return new ProblemResponse(400);
        }
        if (!$data instanceof \stdClass) {
            return new ProblemResponse(400, 'Le corps de la requête doit être un objet JSON.');
        }

        return $data;
    }
}
