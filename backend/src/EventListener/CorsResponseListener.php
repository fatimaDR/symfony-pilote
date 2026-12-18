<?php

declare(strict_types=1);

namespace App\EventListener;

use App\Cors\AllowedOriginEnvVarProcessor;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Complète Nelmio pour /api/ (ADR 007) :
 * - CA193 : toute réponse à une requête portant Origin a « Vary: Origin » (ajouté, sans écraser) ;
 * - plan B, CA195 : un préflight d'origine refusée perd tout Access-Control-Allow-* ;
 * - un en-tête Origin vide ou égal à la sentinelle CLOSED est toujours refusé (préflight ou appel réel) : aucun Access-Control-Allow-*.
 */
#[AsEventListener(event: KernelEvents::RESPONSE, priority: -10)]
final class CorsResponseListener
{
    public function __invoke(ResponseEvent $event): void
    {
        $request = $event->getRequest();
        if (!$event->isMainRequest()
            || !$request->headers->has('Origin')
            || !str_starts_with($request->getPathInfo(), '/api/')) {
            return;
        }

        $response = $event->getResponse();
        $response->setVary('Origin', false);

        $headers = $response->headers;
        $origin = (string) $request->headers->get('Origin');
        $isPreflight = 'OPTIONS' === $request->getMethod() && $request->headers->has('Access-Control-Request-Method');
        if ('' !== $origin && AllowedOriginEnvVarProcessor::CLOSED !== $origin && (!$isPreflight || $headers->get('Access-Control-Allow-Origin') === $origin)) {
            return;
        }
        foreach (array_keys($headers->all()) as $name) {
            if (str_starts_with((string) $name, 'access-control-allow-')) {
                $headers->remove((string) $name);
            }
        }
    }
}
