<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Validator\ConstraintViolationListInterface;

/**
 * Réponse d'erreur `application/problem+json` (RFC 9457) aux textes fixes :
 * aucune trace, aucun nom de classe, aucune valeur saisie.
 */
final class ProblemResponse extends JsonResponse
{
    private const TITLES = [
        400 => 'Requête invalide',
        401 => 'Authentification requise',
        403 => 'Accès refusé',
        404 => 'Ressource introuvable',
        405 => 'Méthode non autorisée',
        409 => 'Conflit',
        415 => 'Type de contenu non supporté',
        422 => 'Données invalides',
        429 => 'Trop de requêtes',
        500 => 'Erreur interne',
    ];

    private const DETAILS = [
        400 => 'La requête est illisible ou mal formée.',
        401 => 'Une authentification valide est requise.',
        403 => 'Cette action est interdite.',
        404 => 'La ressource demandée est introuvable.',
        405 => 'Cette méthode n\'est pas autorisée sur cette ressource.',
        409 => 'La demande est en conflit avec l\'état actuel des données.',
        415 => 'Le contenu doit être envoyé en application/json.',
        422 => 'Les données envoyées sont invalides.',
        429 => 'Trop de requêtes, réessayez plus tard.',
        500 => 'Une erreur interne est survenue.',
    ];

    /**
     * @param list<array{propertyPath: string, title: string}> $violations
     * @param array<string, string|list<string>>               $headers
     */
    public function __construct(int $status, ?string $detail = null, array $violations = [], array $headers = [])
    {
        $fallback = $status >= 500 ? 500 : 400;
        $body = [
            'type' => 'about:blank',
            'title' => self::TITLES[$status] ?? self::TITLES[$fallback],
            'status' => $status,
            'detail' => $detail ?? self::DETAILS[$status] ?? self::DETAILS[$fallback],
        ];
        if ([] !== $violations) {
            $body['violations'] = $violations;
        }

        $headers['Content-Type'] = 'application/problem+json';
        parent::__construct($body, $status, $headers);
    }

    public static function fromViolations(ConstraintViolationListInterface $violations): self
    {
        $items = [];
        foreach ($violations as $violation) {
            $items[] = [
                'propertyPath' => $violation->getPropertyPath(),
                'title' => (string) $violation->getMessage(),
            ];
        }

        return new self(422, null, $items);
    }
}
