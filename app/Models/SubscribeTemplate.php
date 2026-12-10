<?php

namespace App\Models;

use App\Protocols\Clash;
use App\Protocols\ClashMeta;
use App\Protocols\SingBox;
use App\Protocols\Stash;
use App\Protocols\Surge;
use App\Protocols\Surfboard;
use Illuminate\Database\Eloquent\Model;

class SubscribeTemplate extends Model
{
    protected $table = 'v2_subscribe_templates';
    protected $guarded = [];

    public const CLIENTS = [
        'singbox' => [SingBox::class, 'default.sing-box.json'],
        'clash' => [Clash::class, 'default.clash.yaml'],
        'clashmeta' => [ClashMeta::class, 'default.clash.yaml'],
        'stash' => [Stash::class, 'default.clash.yaml'],
        'surge' => [Surge::class, 'default.surge.conf'],
        'surfboard' => [Surfboard::class, 'default.surfboard.conf'],
    ];

    public static function builtin(string $client): string
    {
        $content = file_get_contents(resource_path('rules/' . self::CLIENTS[$client][1]));
        if ($content === false || $content === '') {
            throw new \RuntimeException('内置订阅模板不可读');
        }
        return $content;
    }

    public static function getContent(string $name): ?string
    {
        // This indexed slot is written in the same transaction as catalog changes.
        // Do not cache by client name: an in-flight read could restore stale content after activation.
        return self::where('name', $name)->value('content');
    }
}
