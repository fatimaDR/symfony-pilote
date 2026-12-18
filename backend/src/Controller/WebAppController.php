<?php

declare(strict_types=1);

namespace App\Controller;

use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Page fixe qui charge l'interface React (ADR 004) : aucune donnée de la requête n'y entre.
 */
final readonly class WebAppController
{
    private const string PAGE = <<<'HTML'
        <!DOCTYPE html>
        <html lang="fr">
        <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Mes tâches</title>
        <link rel="stylesheet" href="/build/app.css">
        </head>
        <body>
        <div id="root"></div>
        <noscript>Cette application a besoin de JavaScript. Activez-le dans votre navigateur pour gérer vos tâches.</noscript>
        <script type="module" src="/build/app.js"></script>
        </body>
        </html>
        HTML;

    private const string CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    #[Route('/', name: 'web_home', methods: ['GET'])]
    #[Route('/connexion', name: 'web_login', methods: ['GET'])]
    #[Route('/inscription', name: 'web_register', methods: ['GET'])]
    #[Route('/compte', name: 'web_account', methods: ['GET'])]
    #[Route('/donnees-personnelles', name: 'web_personal_data', methods: ['GET'])]
    #[Route('/etiquettes', name: 'web_labels', methods: ['GET'])]
    #[Route('/taches', name: 'web_tasks', methods: ['GET'])]
    #[Route('/taches/{id}', name: 'web_task', requirements: ['id' => '\d+|nouvelle'], methods: ['GET'])]
    public function __invoke(): Response
    {
        $response = new Response(self::PAGE, Response::HTTP_OK, ['Content-Type' => 'text/html; charset=UTF-8']);
        $response->headers->set('Content-Security-Policy', self::CSP);
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('Referrer-Policy', 'no-referrer');
        // Symfony ajoute « private » à toute réponse sans public/private : la valeur envoyée est « no-store, private ».
        $response->headers->set('Cache-Control', 'no-store');
        $response->setPrivate();

        return $response;
    }
}
