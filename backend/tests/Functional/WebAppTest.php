<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpFoundation\Response;

/**
 * Page de l'interface web : liste fermée de routes, en-têtes de sécurité, page fixe (ADR 004).
 */
final class WebAppTest extends ApiTestCase
{
    private const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    /** @return list<array{string}> */
    public static function pages(): array
    {
        return [['/'], ['/connexion'], ['/inscription'], ['/compte'], ['/donnees-personnelles'], ['/etiquettes'], ['/taches'], ['/taches/12'], ['/taches/nouvelle']];
    }

    private function assertWebPage(Response $response): void
    {
        self::assertSame(200, $response->getStatusCode());
        self::assertStringStartsWith('text/html', (string) $response->headers->get('Content-Type'));
        self::assertSame(self::CSP, $response->headers->get('Content-Security-Policy'));
        self::assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
        self::assertSame('no-referrer', $response->headers->get('Referrer-Policy'));
        // Valeur réellement envoyée : Symfony ajoute « private » à « no-store ».
        self::assertSame('no-store, private', $response->headers->get('Cache-Control'));
    }

    #[DataProvider('pages')]
    public function testEachPageGives200WithHeadersAndFixedContent(string $uri): void
    {
        $this->client->request('GET', $uri);

        $response = $this->client->getResponse();
        $this->assertWebPage($response);
        $html = (string) $response->getContent();
        self::assertStringContainsString('<html lang="fr">', $html);
        self::assertStringContainsString('<meta charset="utf-8">', $html);
        self::assertStringContainsString('name="viewport"', $html);
        self::assertStringContainsString('<title>Mes tâches</title>', $html);
        self::assertStringContainsString('<link rel="stylesheet" href="/build/app.css">', $html);
        self::assertStringContainsString('<div id="root"></div>', $html);
        self::assertStringContainsString('<noscript>', $html);
        self::assertStringContainsString('<script type="module" src="/build/app.js"></script>', $html);
    }

    public function testPageIsIdenticalWithOrWithoutAuthorizationHeaderEvenInvalid(): void
    {
        $this->client->request('GET', '/taches');
        $reference = (string) $this->client->getResponse()->getContent();

        foreach (['Bearer jeton-invalide', 'Bearer', 'n-importe-quoi'] as $value) {
            $this->client->request('GET', '/taches', server: ['HTTP_AUTHORIZATION' => $value]);
            $this->assertWebPage($this->client->getResponse());
            self::assertSame($reference, $this->client->getResponse()->getContent());
        }
    }

    public function testPageContainsNothingFromTheRequest(): void
    {
        $this->client->request('GET', '/taches/12?q=<b>MARQUEUR-77</b>', server: ['HTTP_USER_AGENT' => 'MARQUEUR-78']);

        self::assertStringNotContainsString('MARQUEUR', (string) $this->client->getResponse()->getContent());
        self::assertStringNotContainsString('12', (string) $this->client->getResponse()->getContent());
    }

    #[DataProvider('unknownPages')]
    public function testOtherAddressesStayInError404(string $uri): void
    {
        $this->client->request('GET', $uri);

        self::assertResponseStatusCodeSame(404);
        self::assertNull($this->client->getResponse()->headers->get('Content-Security-Policy'));
    }

    /** @return list<array{string}> */
    public static function unknownPages(): array
    {
        return [['/taches/abc'], ['/taches/12/modifier'], ['/taches/-1'], ['/hors-api'], ['/connexion/x']];
    }

    #[DataProvider('writeMethods')]
    public function testOnlyGetIsAccepted(string $method): void
    {
        $this->client->request($method, '/connexion');

        self::assertResponseStatusCodeSame(405);
    }

    /** @return list<array{string}> */
    public static function writeMethods(): array
    {
        return [['POST'], ['PUT'], ['PATCH'], ['DELETE']];
    }

    public function testNoSessionNorCookieIsCreated(): void
    {
        $this->client->request('GET', '/compte');

        $response = $this->client->getResponse();
        self::assertCount(0, $response->headers->getCookies());
        self::assertNull($response->headers->get('Set-Cookie'));
        self::assertCount(0, $this->client->getCookieJar()->all());
    }

    public function testNoInlineScriptNorStyle(): void
    {
        $this->client->request('GET', '/');

        $html = (string) $this->client->getResponse()->getContent();
        self::assertSame(1, preg_match_all('#<script\b#i', $html));
        self::assertSame(1, preg_match('#<script type="module" src="/build/app\.js"></script>#', $html));
        self::assertSame(0, preg_match('#<style\b#i', $html));
        self::assertSame(0, preg_match('#\sstyle\s*=#i', $html));
        self::assertSame(0, preg_match('#\son[a-z]+\s*=#i', $html));
        self::assertSame(0, preg_match('#javascript:#i', $html));
    }
}
