<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use PHPUnit\Framework\Attributes\DataProvider;

/**
 * API des étiquettes (CA131 à CA146, CA164 à CA166). La concurrence (CA139, CA146) est prouvée
 * par un essai à plusieurs processus (ADR 006, essai 7), pas ici.
 */
final class LabelApiTest extends ApiTestCase
{
    private const PASSWORD = 'mot-de-passe-long-1';

    private function token(string $email = 'alice@example.test'): string
    {
        return $this->createUserAndToken($email, self::PASSWORD);
    }

    private function userId(string $email): int
    {
        return (int) $this->connection()->fetchOne('SELECT id FROM app_user WHERE email = ?', [$email]);
    }

    private function assertProblem(int $status): void
    {
        self::assertResponseStatusCodeSame($status);
        self::assertSame('application/problem+json', $this->client->getResponse()->headers->get('Content-Type'));
    }

    /** Insère directement une étiquette (clé simple) et renvoie son identifiant. */
    private function insertLabel(string $email, string $name, ?string $key = null): int
    {
        $this->connection()->insert('label', [
            'owner_id' => $this->userId($email),
            'name' => $name,
            'name_key' => $key ?? mb_strtolower($name),
        ]);

        return (int) $this->connection()->lastInsertId();
    }

    private function insertTaskWith(string $email, int $labelId, string $title = 'Tâche'): int
    {
        $this->connection()->insert('task', [
            'owner_id' => $this->userId($email),
            'title' => $title,
            'status' => 'a_faire',
            'priority' => 'normale',
        ]);
        $taskId = (int) $this->connection()->lastInsertId();
        $this->connection()->insert('task_label', ['task_id' => $taskId, 'label_id' => $labelId]);

        return $taskId;
    }

    private function labelCount(): int
    {
        return (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM label');
    }

    /** @return array<string, mixed>|false */
    private function row(int $id): array|false
    {
        return $this->connection()->fetchAssociative('SELECT * FROM label WHERE id = ?', [$id]);
    }

    /** @return array{int, string, array<string, list<string|null>>} code, corps, en-têtes sans la date */
    private function responseShape(): array
    {
        $response = $this->client->getResponse();
        $headers = $response->headers->all();
        unset($headers['date']);

        return [$response->getStatusCode(), (string) $response->getContent(), $headers];
    }

    // ---- Création (CA131, CA134 à CA138) ----

    public function testCreateReturns201WithLocationAndStoresTheLabelForTheCaller(): void
    {
        $token = $this->token();

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $token);

        self::assertResponseStatusCodeSame(201);
        $data = $this->responseData();
        self::assertSame(['id', 'name', 'taskCount'], array_keys($data));
        self::assertSame('Travail', $data['name']);
        self::assertSame(0, $data['taskCount']);
        $location = (string) $this->client->getResponse()->headers->get('Location');
        self::assertSame('/api/labels/'.$data['id'], $location);
        $row = $this->row((int) $data['id']);
        self::assertIsArray($row);
        self::assertSame($this->userId('alice@example.test'), (int) $row['owner_id']);
        self::assertSame('travail', $row['name_key']);

        $this->jsonRequest('GET', $location, null, $token);
        self::assertResponseStatusCodeSame(200);
        self::assertSame($data, $this->responseData());
    }

    public function testCreateIgnoresOwnerAndIdentifierSentByTheClient(): void
    {
        $token = $this->token();
        $this->token('bob@example.test');

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail', 'owner' => $this->userId('bob@example.test'), 'id' => 1], $token);

        self::assertResponseStatusCodeSame(201);
        $row = $this->row((int) $this->responseData()['id']);
        self::assertIsArray($row);
        self::assertSame($this->userId('alice@example.test'), (int) $row['owner_id']);
    }

    /** @return iterable<string, array{string}> */
    public static function acceptedNames(): iterable
    {
        yield '1 caractère' => ['a'];
        yield '30 caractères' => [str_repeat('é', 30)];
        yield '30 emoji (graphèmes)' => [str_repeat('☀️', 30)];
        yield 'emoji composé seul' => ["\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}"];
        yield 'technicien avec teint' => ["\u{1F468}\u{1F3FD}\u{200D}\u{1F4BB}"];
        yield 'drapeau d\'Écosse (étiquettes)' => ["\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}"];
        yield 'accents et emoji' => ['Été ☀️'];
        yield 'HTML' => ['<b>x</b>'];
    }

    #[DataProvider('acceptedNames')]
    public function testCreateAcceptsAndReturnsTheNameAsTyped(string $name): void
    {
        $token = $this->token();

        $this->jsonRequest('POST', '/api/labels', ['name' => $name], $token);

        self::assertResponseStatusCodeSame(201);
        self::assertSame($name, $this->responseData()['name']);
        self::assertSame(1, $this->labelCount());
    }

    /** @return iterable<string, array{mixed}> */
    public static function invalidNames(): iterable
    {
        yield 'vide' => [''];
        yield 'espaces' => ['     '];
        yield 'espaces insécables' => ["\u{00A0}\u{00A0}"];
        yield '31 caractères' => [str_repeat('a', 31)];
        yield '31 emoji' => [str_repeat('☀️', 31)];
        yield 'trop de points de code' => [str_repeat("\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}", 30)];
        yield 'invisible seul' => ["\u{200B}"];
        yield 'null' => [null];
        yield 'nombre' => [123];
        yield 'booléen' => [true];
        yield 'liste' => [['a']];
        yield 'objet' => [['a' => 'b']];
        yield 'retour à la ligne' => ["a\nb"];
        yield 'tabulation interne' => ["a\tb"];
        yield 'tabulation en bordure' => ["\tabc"];
        yield 'retour chariot en fin' => ["abc\r"];
        yield 'caractère nul' => ["a\u{0000}b"];
        yield 'séparateur de ligne' => ["a\u{2028}b"];
        yield 'saut de ligne final' => ["abc\n"];
        yield 'espace de largeur nulle interne' => ["a\u{200B}b"];
        yield 'inversion bidi' => ["a\u{202E}b"];
        yield 'liant seul' => ["\u{200D}"];
        yield 'étiquette de drapeau seule' => ["\u{E0067}"];
        yield 'liant au milieu d\'un mot' => ["Trav\u{200D}ail"];
        yield 'liant final' => ["Travail\u{200D}"];
        yield 'étiquette après du texte' => ["Travail\u{E0067}"];
        yield 'drapeau non terminé' => ["\u{1F3F4}\u{E0067}"];
    }

    #[DataProvider('invalidNames')]
    public function testCreateRejectsInvalidNamesWith422AndCreatesNothing(mixed $name): void
    {
        $token = $this->token();

        $this->jsonRequest('POST', '/api/labels', ['name' => $name], $token);

        $this->assertProblem(422);
        self::assertSame(['name'], $this->violationPaths());
        self::assertSame(0, $this->labelCount());
    }

    public function testCreateWithoutNameIs422(): void
    {
        $token = $this->token();

        $this->jsonRequest('POST', '/api/labels', new \stdClass(), $token);

        $this->assertProblem(422);
        self::assertSame(['name'], $this->violationPaths());
    }

    public function testCreateTrimsEdgesAndCollapsesInnerSpaces(): void
    {
        $token = $this->token();

        $this->jsonRequest('POST', '/api/labels', ['name' => "  Rendez   \u{00A0} vous  "], $token);

        self::assertResponseStatusCodeSame(201);
        self::assertSame('Rendez vous', $this->responseData()['name']);
        self::assertSame('Rendez vous', $this->connection()->fetchOne('SELECT name FROM label'));
    }

    public function testCreateStoresTheNameInNfc(): void
    {
        $token = $this->token();

        $this->jsonRequest('POST', '/api/labels', ['name' => "Cafe\u{0301}"], $token);

        self::assertResponseStatusCodeSame(201);
        self::assertSame("Caf\u{00E9}", $this->responseData()['name']);
    }

    // ---- Doublons (CA137, CA138) ----

    /** @return iterable<string, array{string, string}> */
    public static function duplicateNames(): iterable
    {
        yield 'minuscules' => ['Travail', 'travail'];
        yield 'majuscules' => ['Travail', 'TRAVAIL'];
        yield 'espaces autour' => ['Travail', '  Travail  '];
        yield 'accent' => ['Café', 'cafe'];
        yield 'accent et casse' => ['café', 'CAFÉ'];
        yield 'composé et décomposé' => ["Caf\u{00E9}", "Cafe\u{0301}"];
    }

    #[DataProvider('duplicateNames')]
    public function testCreateRefusesADuplicateWith409AndCreatesNothing(string $existing, string $new): void
    {
        $token = $this->token();
        $this->jsonRequest('POST', '/api/labels', ['name' => $existing], $token);
        self::assertResponseStatusCodeSame(201);

        $this->jsonRequest('POST', '/api/labels', ['name' => $new], $token);

        $this->assertProblem(409);
        self::assertSame(['name'], $this->violationPaths());
        self::assertSame('Cette étiquette existe déjà.', $this->responseData()['violations'][0]['title']);
        self::assertSame(1, $this->labelCount());
    }

    public function testDuplicateWithATrailingNewlineIsRefusedAs422Not409(): void
    {
        $token = $this->token();
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $token);
        self::assertResponseStatusCodeSame(201);

        $this->jsonRequest('POST', '/api/labels', ['name' => "Travail\n"], $token);

        $this->assertProblem(422);
        self::assertSame(['name'], $this->violationPaths());
        self::assertSame(1, $this->labelCount());
    }

    public function testAHundredThousandByteNameIsRefusedWith422(): void
    {
        $token = $this->token();
        $name = str_repeat('é', 50000);
        self::assertSame(100000, \strlen($name));

        $this->jsonRequest('POST', '/api/labels', ['name' => $name], $token);

        $this->assertProblem(422);
        self::assertSame(['name'], $this->violationPaths());
        self::assertSame('Le nom ne doit pas dépasser 30 caractères.', $this->responseData()['violations'][0]['title']);
        self::assertSame(0, $this->labelCount());
    }

    public function testCreationForAnAccountDeletedDuringTheRequestInsertsNothing(): void
    {
        $this->token();
        $em = static::getContainer()->get(\Doctrine\ORM\EntityManagerInterface::class);
        $owner = $em->getRepository(\App\Entity\User::class)->findOneBy(['email' => 'alice@example.test']);
        self::assertInstanceOf(\App\Entity\User::class, $owner);
        $this->connection()->executeStatement('DELETE FROM app_user WHERE id = ?', [$owner->getId()]);

        $manager = static::getContainer()->get(\App\Service\LabelManager::class);
        try {
            $manager->create($owner, 'Travail');
            self::fail('AccountNoLongerExistsException attendue.');
        } catch (\App\Exception\AccountNoLongerExistsException) {
            self::assertSame(0, $this->labelCount());
        }
    }

    public function testTwoAccountsCanUseTheSameName(): void
    {
        $alice = $this->token('alice@example.test');
        $bob = $this->token('bob@example.test');

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $alice);
        self::assertResponseStatusCodeSame(201);
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $bob);
        self::assertResponseStatusCodeSame(201);

        self::assertSame(2, $this->labelCount());
    }

    public function testDuplicateIsAnswered409AndNot500AndTheNextCreationStillWorks(): void
    {
        $token = $this->token();
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $token);

        $this->jsonRequest('POST', '/api/labels', ['name' => 'TRAVAIL'], $token);
        $this->assertProblem(409);

        // Le gestionnaire est remis à neuf après l'erreur d'index : la requête suivante réussit.
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Maison'], $token);
        self::assertResponseStatusCodeSame(201);
        self::assertSame(2, $this->labelCount());
    }

    // ---- Plafond de 50 (CA139) ----

    private function fillTo50(string $email): void
    {
        for ($i = 1; $i <= 50; ++$i) {
            $this->insertLabel($email, 'Étiquette '.$i);
        }
    }

    public function testFiftyThenFiftyFirstThenDeletionThenCreation(): void
    {
        $token = $this->token();
        for ($i = 1; $i <= 49; ++$i) {
            $this->insertLabel('alice@example.test', 'E'.$i);
        }

        // La 50e passe : « >= 50 » compte les étiquettes déjà présentes (M4).
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Cinquantième'], $token);
        self::assertResponseStatusCodeSame(201);
        $fiftieth = (int) $this->responseData()['id'];
        self::assertSame(50, $this->labelCount());

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Cinquante et unième'], $token);
        $this->assertProblem(409);
        self::assertSame('Vous avez atteint le maximum de 50 étiquettes.', $this->responseData()['violations'][0]['title']);
        self::assertSame(50, $this->labelCount());

        $this->jsonRequest('DELETE', '/api/labels/'.$fiftieth, null, $token);
        self::assertResponseStatusCodeSame(204);

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Cinquante et unième'], $token);
        self::assertResponseStatusCodeSame(201);
        self::assertSame(50, $this->labelCount());
    }

    public function testMaximumTakesPrecedenceOverDuplicate(): void
    {
        $token = $this->token();
        $this->fillTo50('alice@example.test');

        $this->jsonRequest('POST', '/api/labels', ['name' => 'étiquette 1'], $token);

        $this->assertProblem(409);
        self::assertSame('Vous avez atteint le maximum de 50 étiquettes.', $this->responseData()['violations'][0]['title']);
    }

    public function testTheLimitIsPerAccount(): void
    {
        $this->token('alice@example.test');
        $bob = $this->token('bob@example.test');
        $this->fillTo50('alice@example.test');

        $this->jsonRequest('POST', '/api/labels', ['name' => 'Travail'], $bob);

        self::assertResponseStatusCodeSame(201);
    }

    public function testRenamingStillWorksAtTheLimit(): void
    {
        $token = $this->token();
        $this->fillTo50('alice@example.test');
        $id = (int) $this->connection()->fetchOne('SELECT MIN(id) FROM label');

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => 'Renommée'], $token);

        self::assertResponseStatusCodeSame(200);
    }

    // ---- Liste (CA132, CA133) ----

    public function testListIsEmptyForANewUser(): void
    {
        $token = $this->token();

        $this->jsonRequest('GET', '/api/labels', null, $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(['items' => []], $this->responseData());
        self::assertStringContainsString('"items":[]', (string) $this->client->getResponse()->getContent());
    }

    public function testListIsSortedIgnoringCaseAndAccentsWithTaskCounts(): void
    {
        $token = $this->token();
        $this->jsonRequest('POST', '/api/labels', ['name' => 'zèbre'], $token);
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Été'], $token);
        $this->jsonRequest('POST', '/api/labels', ['name' => 'Abeille'], $token);
        $this->jsonRequest('POST', '/api/labels', ['name' => 'fleur'], $token);
        $ete = (int) $this->connection()->fetchOne('SELECT id FROM label WHERE name = ?', ['Été']);
        $this->insertTaskWith('alice@example.test', $ete, 'T1');
        $this->insertTaskWith('alice@example.test', $ete, 'T2');

        $this->jsonRequest('GET', '/api/labels', null, $token);

        self::assertResponseStatusCodeSame(200);
        $items = $this->responseData()['items'];
        self::assertSame(['Abeille', 'Été', 'fleur', 'zèbre'], array_column($items, 'name'));
        self::assertSame([0, 2, 0, 0], array_column($items, 'taskCount'));
        self::assertSame(['id', 'name', 'taskCount'], array_keys($items[0]));
    }

    // ---- Renommage (CA140 à CA142) ----

    public function testRenameKeepsTheIdentifierAndTheLinks(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');
        $taskId = $this->insertTaskWith('alice@example.test', $id);

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => 'Boulot'], $token);

        self::assertResponseStatusCodeSame(200);
        self::assertSame(['id' => $id, 'name' => 'Boulot', 'taskCount' => 1], $this->responseData());
        $row = $this->row($id);
        self::assertIsArray($row);
        self::assertSame('boulot', $row['name_key']);
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label WHERE task_id = ? AND label_id = ?', [$taskId, $id]));
    }

    public function testRenameToAnotherLabelsNameIs409AndChangesNothing(): void
    {
        $token = $this->token();
        $this->insertLabel('alice@example.test', 'Travail');
        $maison = $this->insertLabel('alice@example.test', 'Maison');
        $before = $this->row($maison);

        $this->jsonRequest('PATCH', '/api/labels/'.$maison, ['name' => 'travail'], $token);

        $this->assertProblem(409);
        self::assertSame(['name'], $this->violationPaths());
        self::assertSame($before, $this->row($maison));

        // Après l'erreur, le renommage suivant fonctionne.
        $this->jsonRequest('PATCH', '/api/labels/'.$maison, ['name' => 'Foyer'], $token);
        self::assertResponseStatusCodeSame(200);
    }

    public function testRenameWithOnlyTheCaseOrWithTheSameNameSucceeds(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => 'TRAVAIL'], $token);
        self::assertResponseStatusCodeSame(200);
        self::assertSame('TRAVAIL', $this->responseData()['name']);

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => 'TRAVAIL'], $token);
        self::assertResponseStatusCodeSame(200);
    }

    #[DataProvider('invalidNames')]
    public function testRenameRejectsInvalidNamesWith422AndKeepsTheLabel(mixed $name): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');
        $before = $this->row($id);

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => $name], $token);

        $this->assertProblem(422);
        self::assertSame(['name'], $this->violationPaths());
        self::assertSame($before, $this->row($id));
    }

    public function testRenameTrimsAndCollapsesSpaces(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => "  Deux   mots \t"], $token);
        $this->assertProblem(422);

        $this->jsonRequest('PATCH', '/api/labels/'.$id, ['name' => '  Deux   mots  '], $token);
        self::assertResponseStatusCodeSame(200);
        self::assertSame('Deux mots', $this->responseData()['name']);
    }

    // ---- Suppression (CA143) ----

    public function testDeleteDetachesTheLabelAndKeepsTheTasks(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');
        $other = $this->insertLabel('alice@example.test', 'Maison');
        $taskId = $this->insertTaskWith('alice@example.test', $id, 'Garder');
        $this->connection()->insert('task_label', ['task_id' => $taskId, 'label_id' => $other]);

        $this->jsonRequest('DELETE', '/api/labels/'.$id, null, $token);

        self::assertResponseStatusCodeSame(204);
        self::assertSame('', (string) $this->client->getResponse()->getContent());
        self::assertFalse($this->row($id));
        self::assertSame('Garder', $this->connection()->fetchOne('SELECT title FROM task WHERE id = ?', [$taskId]));
        self::assertSame([$other], array_map(intval(...), $this->connection()->fetchFirstColumn('SELECT label_id FROM task_label WHERE task_id = ?', [$taskId])));
        $this->jsonRequest('GET', '/api/labels', null, $token);
        self::assertSame(['Maison'], array_column($this->responseData()['items'], 'name'));
    }

    // ---- 404 (CA144, CA165) ----

    public function testMissingDeletedAndNonNumericIdentifiersAre404(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');
        $this->jsonRequest('DELETE', '/api/labels/'.$id, null, $token);
        self::assertResponseStatusCodeSame(204);

        foreach (['PATCH', 'DELETE', 'GET'] as $method) {
            foreach ([(string) $id, '9999999', '0', '4294967296', '99999999999', 'abc', '-1', '1.5'] as $badId) {
                $this->jsonRequest($method, '/api/labels/'.$badId, 'PATCH' === $method ? ['name' => 'Autre'] : null, $token);
                $this->assertProblem(404);
            }
        }
        self::assertSame(0, $this->labelCount());
    }

    public function testAnotherAccountsLabelGetsTheSameAnswerAsAMissingOne(): void
    {
        $alice = $this->token('alice@example.test');
        $this->token('bob@example.test');
        $bobsLabel = $this->insertLabel('bob@example.test', 'Secret de Bob');
        $bobsTask = $this->insertTaskWith('bob@example.test', $bobsLabel);
        $before = $this->row($bobsLabel);

        foreach ([['PATCH', ['name' => 'Piraté']], ['DELETE', null], ['GET', null]] as [$method, $body]) {
            $this->jsonRequest($method, '/api/labels/'.$bobsLabel, $body, $alice);
            $foreign = $this->responseShape();

            $this->jsonRequest($method, '/api/labels/9999999', $body, $alice);
            $missing = $this->responseShape();

            self::assertSame(404, $foreign[0]);
            self::assertSame($missing, $foreign, $method);
            self::assertStringNotContainsString('Secret', $foreign[1]);
        }

        self::assertSame($before, $this->row($bobsLabel));
        self::assertSame(1, (int) $this->connection()->fetchOne('SELECT COUNT(*) FROM task_label WHERE task_id = ?', [$bobsTask]));
    }

    public function testRenamingToTheNameOfAnotherAccountsLabelRevealsNothing(): void
    {
        $alice = $this->token('alice@example.test');
        $this->token('bob@example.test');
        $this->insertLabel('bob@example.test', 'Travail');
        $mine = $this->insertLabel('alice@example.test', 'Maison');

        $this->jsonRequest('PATCH', '/api/labels/'.$mine, ['name' => 'Travail'], $alice);

        self::assertResponseStatusCodeSame(200);
    }

    // ---- Isolement (CA166) ----

    public function testListAndCountsNeverShowAnotherAccount(): void
    {
        $alice = $this->token('alice@example.test');
        $this->token('bob@example.test');
        $mine = $this->insertLabel('alice@example.test', 'Alpha');
        $bobs = $this->insertLabel('bob@example.test', 'Bêta-de-Bob');
        $this->insertTaskWith('bob@example.test', $bobs);
        $this->insertTaskWith('bob@example.test', $bobs);
        $this->insertTaskWith('alice@example.test', $mine);

        $this->jsonRequest('GET', '/api/labels', null, $alice);

        self::assertResponseStatusCodeSame(200);
        self::assertSame([['id' => $mine, 'name' => 'Alpha', 'taskCount' => 1]], $this->responseData()['items']);
        self::assertStringNotContainsString('Bob', (string) $this->client->getResponse()->getContent());
    }

    // ---- Corps illisible, type de contenu (CA145) ----

    /** @return iterable<string, array{string}> */
    public static function unreadableBodies(): iterable
    {
        yield 'JSON illisible' => ['{"name":'];
        yield 'liste' => ['["a"]'];
        yield 'texte JSON' => ['"Travail"'];
        yield 'nombre JSON' => ['42'];
        yield 'null JSON' => ['null'];
        yield 'UTF-8 invalide' => ["{\"name\":\"abc\xff\xfe\"}"];
    }

    #[DataProvider('unreadableBodies')]
    public function testCreateAndRenameAnswer400ForAnUnreadableBody(string $body): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');

        $this->jsonRequest('POST', '/api/labels', $body, $token);
        $this->assertProblem(400);
        $this->jsonRequest('PATCH', '/api/labels/'.$id, $body, $token);
        $this->assertProblem(400);

        self::assertSame(1, $this->labelCount());
        $row = $this->row($id);
        self::assertIsArray($row);
        self::assertSame('Travail', $row['name']);
    }

    public function testCreateAndRenameAnswer415WithoutAJsonContentType(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');

        foreach (['text/plain', 'application/x-www-form-urlencoded', ''] as $type) {
            $this->jsonRequest('POST', '/api/labels', '{"name":"X"}', $token, ['CONTENT_TYPE' => $type]);
            $this->assertProblem(415);
            $this->jsonRequest('PATCH', '/api/labels/'.$id, '{"name":"X"}', $token, ['CONTENT_TYPE' => $type]);
            $this->assertProblem(415);
        }

        self::assertSame(1, $this->labelCount());
    }

    // ---- 401 avant tout le reste (CA164) ----

    public function testEveryRouteAnswers401BeforeAnyOtherErrorForEveryKindOfBadToken(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');
        $before = $this->row($id);

        $calls = [
            ['GET', '/api/labels', null],
            ['POST', '/api/labels', ['name' => 'X']],
            ['POST', '/api/labels', ['name' => '']],
            ['POST', '/api/labels', '{illisible'],
            ['GET', '/api/labels/'.$id, null],
            ['PATCH', '/api/labels/'.$id, ['name' => 'X']],
            ['PATCH', '/api/labels/'.$id, ['name' => '']],
            ['PATCH', '/api/labels/9999999', ['name' => 'X']],
            ['DELETE', '/api/labels/'.$id, null],
            ['DELETE', '/api/labels/9999999', null],
        ];

        $kinds = [
            'absent' => [null, []],
            'inconnu' => [str_repeat('a', 43), []],
            'mal formé' => [null, ['HTTP_AUTHORIZATION' => 'Bearer']],
            'autre schéma' => [null, ['HTTP_AUTHORIZATION' => 'Basic '.base64_encode('a:b')]],
            'vide' => [null, ['HTTP_AUTHORIZATION' => 'Bearer ']],
        ];
        $bodies = [];
        foreach ($kinds as [$bad, $headers]) {
            foreach ($calls as [$method, $uri, $body]) {
                $this->jsonRequest($method, $uri, $body, $bad, $headers);
                $this->assertProblem(401);
                $bodies[] = (string) $this->client->getResponse()->getContent();
            }
        }
        self::assertCount(1, array_unique($bodies));

        // Expiré.
        $this->connection()->executeStatement('UPDATE access_token SET expires_at = ? WHERE id > 0', [time() - 1]);
        foreach ($calls as [$method, $uri, $body]) {
            $this->jsonRequest($method, $uri, $body, $token);
            $this->assertProblem(401);
        }

        self::assertSame($before, $this->row($id));
        self::assertSame(1, $this->labelCount());
    }

    public function testEveryRouteAnswers401WithAClosedToken(): void
    {
        $token = $this->token();
        $id = $this->insertLabel('alice@example.test', 'Travail');
        $this->jsonRequest('POST', '/api/logout', null, $token);
        self::assertResponseStatusCodeSame(204);

        foreach ([['GET', '/api/labels', null], ['POST', '/api/labels', ['name' => 'X']], ['PATCH', '/api/labels/'.$id, ['name' => 'X']], ['DELETE', '/api/labels/'.$id, null]] as [$method, $uri, $body]) {
            $this->jsonRequest($method, $uri, $body, $token);
            $this->assertProblem(401);
        }
        self::assertSame(1, $this->labelCount());
    }

    // ---- Essai 9 : ordre 401 / 404 ----

    public function testNonNumericIdentifierWithoutTokenIsTheSame404ForLabelsAndTasks(): void
    {
        $this->jsonRequest('PATCH', '/api/labels/abc', ['name' => 'X']);
        $label = $this->responseShape();
        $this->jsonRequest('PATCH', '/api/tasks/abc', ['title' => 'X']);
        $task = $this->responseShape();

        self::assertSame(404, $label[0]);
        self::assertSame($task[0], $label[0]);
    }
}
