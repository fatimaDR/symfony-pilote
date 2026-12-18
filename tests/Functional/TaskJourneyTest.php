<?php

declare(strict_types=1);

namespace App\Tests\Functional;

/**
 * Parcours complet de deux utilisateurs, uniquement par HTTP.
 * Les cas limites sont couverts par les autres fichiers de ce dossier.
 */
final class TaskJourneyTest extends ApiTestCase
{
    private const PASSWORD = 'mot-de-passe-solide';

    /** Inscription puis connexion, par HTTP. */
    private function signUpAndLogIn(string $email): string
    {
        $this->jsonRequest('POST', '/api/register', ['email' => $email, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(201);
        self::assertStringNotContainsString('password', (string) $this->client->getResponse()->getContent());

        $this->jsonRequest('POST', '/api/login', ['email' => $email, 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(200);

        return (string) $this->responseData()['token'];
    }

    /** @return int identifiant de la tâche créée */
    private function create(string $token, array $body): int
    {
        $this->jsonRequest('POST', '/api/tasks', $body, $token);
        self::assertResponseStatusCodeSame(201);

        return (int) $this->responseData()['id'];
    }

    public function testTwoUsersLiveTheWholeJourneyWithoutSeeingEachOther(): void
    {
        // Inscription et connexion : refus d'un doublon et d'un mauvais mot de passe.
        $alice = $this->signUpAndLogIn('alice@example.test');
        $bob = $this->signUpAndLogIn('bob@example.test');
        $this->jsonRequest('POST', '/api/register', ['email' => 'alice@example.test', 'password' => self::PASSWORD]);
        self::assertResponseStatusCodeSame(422);
        $this->jsonRequest('POST', '/api/login', ['email' => 'alice@example.test', 'password' => 'faux-mot-de-passe']);
        self::assertResponseStatusCodeSame(401);

        // Sans jeton : refus.
        $this->jsonRequest('GET', '/api/tasks');
        self::assertResponseStatusCodeSame(401);

        // Liste vide au départ.
        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        self::assertResponseStatusCodeSame(200);
        self::assertSame([], $this->responseData()['items']);

        // Création : Alice 21 tâches (dont 2 en cours), Bob 1 tâche.
        $first = $this->create($alice, ['title' => 'Tâche 1', 'status' => 'en_cours']);
        for ($i = 2; $i <= 20; ++$i) {
            $this->create($alice, ['title' => 'Tâche '.$i]);
            if (2 === $i) {
                self::assertSame(['a_faire', 'normale'], [$this->responseData()['status'], $this->responseData()['priority']]);
            }
        }
        $second = $this->create($alice, ['title' => 'Tâche 21', 'status' => 'en_cours', 'priority' => 'haute']);
        $bobsTask = $this->create($bob, ['title' => 'Secret de Bob']);

        // Liste paginée : 20 puis 1, plus récente d'abord, sans rien de Bob.
        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        $page1 = $this->responseData();
        self::assertCount(20, $page1['items']);
        self::assertSame(21, $page1['total']);
        self::assertSame($second, $page1['items'][0]['id']);
        $this->jsonRequest('GET', '/api/tasks?page=2', null, $alice);
        self::assertSame([$first], array_column($this->responseData()['items'], 'id'));
        $this->jsonRequest('GET', '/api/tasks?page=3', null, $alice);
        self::assertSame([], $this->responseData()['items']);

        // Filtre par statut.
        $this->jsonRequest('GET', '/api/tasks?status=en_cours', null, $alice);
        self::assertSame([$second, $first], array_column($this->responseData()['items'], 'id'));
        self::assertSame(2, $this->responseData()['total']);

        // Filtre ou page invalides.
        $this->jsonRequest('GET', '/api/tasks?status=inconnu', null, $alice);
        self::assertResponseStatusCodeSame(422);
        $this->jsonRequest('GET', '/api/tasks?page=0', null, $alice);
        self::assertResponseStatusCodeSame(422);

        // Bob ne voit que sa tâche.
        $this->jsonRequest('GET', '/api/tasks', null, $bob);
        self::assertSame([$bobsTask], array_column($this->responseData()['items'], 'id'));

        // Consultation de sa propre tâche.
        $this->jsonRequest('GET', '/api/tasks/'.$second, null, $alice);
        self::assertResponseStatusCodeSame(200);
        self::assertSame(
            ['id' => $second, 'title' => 'Tâche 21', 'description' => null, 'status' => 'en_cours', 'priority' => 'haute', 'dueDate' => null, 'labels' => []],
            $this->responseData(),
        );

        // Refus croisés : Alice sur la tâche de Bob, identique à une tâche inexistante.
        $this->jsonRequest('GET', '/api/tasks/9999999', null, $alice);
        self::assertResponseStatusCodeSame(404);
        $missing = (string) $this->client->getResponse()->getContent();
        foreach ([['GET', null], ['PATCH', ['title' => 'Piraté']], ['DELETE', null]] as [$method, $body]) {
            $this->jsonRequest($method, '/api/tasks/'.$bobsTask, $body, $alice);
            self::assertResponseStatusCodeSame(404, $method);
            self::assertSame($missing, (string) $this->client->getResponse()->getContent(), $method);
        }
        $this->jsonRequest('GET', '/api/tasks/'.$bobsTask, null, $bob);
        self::assertSame('Secret de Bob', $this->responseData()['title']);

        // Modification : valeur valide acceptée, valeur invalide refusée sans effet.
        $this->jsonRequest('PATCH', '/api/tasks/'.$first, ['status' => 'terminee'], $alice);
        self::assertResponseStatusCodeSame(200);
        self::assertSame('terminee', $this->responseData()['status']);
        $this->jsonRequest('PATCH', '/api/tasks/'.$first, ['status' => 'fini'], $alice);
        self::assertResponseStatusCodeSame(422);
        $this->jsonRequest('GET', '/api/tasks/'.$first, null, $alice);
        self::assertSame('terminee', $this->responseData()['status']);

        // Suppression : la tâche disparaît de la liste et de la consultation.
        $this->jsonRequest('DELETE', '/api/tasks/'.$first, null, $alice);
        self::assertResponseStatusCodeSame(204);
        $this->jsonRequest('GET', '/api/tasks/'.$first, null, $alice);
        self::assertResponseStatusCodeSame(404);
        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        self::assertSame(20, $this->responseData()['total']);

        // Jeton expiré en fin de parcours : refus, sans rien révéler.
        $this->connection()->executeStatement('UPDATE access_token SET expires_at = ?', [time() - 1]);
        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        self::assertResponseStatusCodeSame(401);
        self::assertStringNotContainsString('Tâche', (string) $this->client->getResponse()->getContent());
        $this->jsonRequest('GET', '/api/tasks/'.$second, null, $alice);
        self::assertResponseStatusCodeSame(401);
    }

    public function testTwoUsersAttachAndFilterLabelsOverHttpWithoutSeeingEachOther(): void
    {
        $alice = $this->signUpAndLogIn('alice@example.test');
        $bob = $this->signUpAndLogIn('bob@example.test');

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $alice);
        self::assertResponseStatusCodeSame(201);
        $work = (int) $this->responseData()['id'];
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Maison'], $alice);
        $home = (int) $this->responseData()['id'];

        $both = $this->create($alice, ['title' => 'Les deux', 'labelIds' => [$work, $home]]);
        $this->create($alice, ['title' => 'Travail seul', 'labelIds' => [$work]]);
        $this->create($alice, ['title' => 'Sans étiquette']);

        $this->jsonRequest('GET', "/api/tasks?label=$work&label=$home", null, $alice);
        self::assertResponseStatusCodeSame(200);
        self::assertSame([$both], array_column($this->responseData()['items'], 'id'));
        self::assertSame(['Maison', 'Travail'], array_column($this->responseData()['items'][0]['labels'], 'name'));

        // Bob ne peut ni utiliser ni filtrer par les étiquettes d'Alice : même 422 qu'une étiquette inexistante.
        $this->jsonRequest('POST', '/api/tasks', ['title' => 'Intrus', 'labelIds' => [$work]], $bob);
        self::assertResponseStatusCodeSame(422);
        $this->jsonRequest('GET', "/api/tasks?label=$work", null, $bob);
        self::assertResponseStatusCodeSame(422);
        $this->jsonRequest('GET', '/api/tasks', null, $bob);
        self::assertSame([], $this->responseData()['items']);

        // Détacher en vidant, puis supprimer une étiquette : la tâche reste.
        $this->jsonRequest('PATCH', '/api/tasks/'.$both, ['labelIds' => []], $alice);
        self::assertSame([], $this->responseData()['labels']);
        $this->jsonRequest('DELETE', '/api/labels/'.$work, null, $alice);
        self::assertResponseStatusCodeSame(204);
        $this->jsonRequest('GET', '/api/tasks', null, $alice);
        self::assertSame(3, $this->responseData()['total']);
    }
}
