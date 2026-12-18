<?php

declare(strict_types=1);

namespace App\Tests\Unit\Http;

use App\Http\ClientIpKey;
use PHPUnit\Framework\TestCase;

final class ClientIpKeyTest extends TestCase
{
    private const SECRET = 'secret-de-test-fictif-0123456789-abcdef';

    public function testSecretShorterThan32BytesIsRefusedWithoutRevealingIt(): void
    {
        $short = 'court-et-fictif-31-octets-xxxxx';
        self::assertSame(31, \strlen($short));

        try {
            new ClientIpKey($short);
            self::fail('Un secret de 31 octets doit être refusé.');
        } catch (\InvalidArgumentException $e) {
            self::assertStringNotContainsString($short, $e->getMessage());
            self::assertStringContainsString('32', $e->getMessage());
        }
    }

    public function testSecretOf32BytesIsAccepted(): void
    {
        self::assertMatchesRegularExpression('/^[0-9a-f]{64}$/', (new ClientIpKey(str_repeat('a', 32)))->for('203.0.113.1'));
    }

    public function testSameIpGivesSameKeyAndDifferentIpsGiveDifferentKeys(): void
    {
        $key = new ClientIpKey(self::SECRET);

        self::assertSame($key->for('203.0.113.1'), $key->for('203.0.113.1'));
        self::assertNotSame($key->for('203.0.113.1'), $key->for('203.0.113.2'));
        self::assertNotSame($key->for('203.0.113.1'), (new ClientIpKey(self::SECRET.'x'))->for('203.0.113.1'));
    }

    public function testKeyNeverContainsTheIp(): void
    {
        $key = (new ClientIpKey(self::SECRET))->for('203.0.113.77');

        self::assertStringNotContainsString('203.0.113.77', $key);
        self::assertDoesNotMatchRegularExpression('/[.]/', $key);
    }
}
