%% Dumps everything ejabberd knows about its own modules, options, listeners
%% and API commands as JSON. Run it through catalog/tools/generate.sh.
-module(exprsn_catalog).
-export([main/1]).

-include_lib("ejabberd/include/ejabberd_commands.hrl").

main([Out]) ->
    _ = application:load(ejabberd),
    {ok, Vsn} = application:get_key(ejabberd, vsn),
    Mods = lists:usort(beams()),
    [code:ensure_loaded(M) || M <- Mods],
    seed_options(),
    Json = #{version => bin(Vsn),
             commands => lists:flatmap(fun commands/1, Mods),
             modules => lists:filtermap(fun module/1, Mods),
             options => options(ejabberd_options_doc:doc()),
             option_defaults => defaults(ejabberd_options:options()),
             listeners => lists:filtermap(fun listener/1, Mods)},
    ok = file:write_file(Out, json:encode(Json)),
    halt(0).

%% Many mod_options/1 callbacks read global options (default_db, use_cache...),
%% so make ejabberd's own defaults readable without starting a server.
seed_options() ->
    catch ets:new(ejabberd_options, [named_table, public, {read_concurrency, true}]),
    [ets:insert(ejabberd_options, {{K, global}, V})
     || {K, V} <- ejabberd_options:options(), K =/= hosts],
    ets:insert(ejabberd_options, {{hosts, global}, [<<"example.org">>]}).

beams() ->
    Dir = filename:join(code:lib_dir(ejabberd), "ebin"),
    [list_to_atom(filename:basename(F, ".beam"))
     || F <- filelib:wildcard(filename:join(Dir, "*.beam"))].

commands(Mod) ->
    case erlang:function_exported(Mod, get_commands_spec, 0) of
        true -> [command(Mod, C) || C <- Mod:get_commands_spec()];
        false -> []
    end.

%% Fields a versioned command leaves at their default are inherited from the
%% previous version, so report which ones were left unset ("null").
command(Mod, #ejabberd_commands{} = C) ->
    D = #ejabberd_commands{},
    #{name => C#ejabberd_commands.name,
      module => Mod,
      version => C#ejabberd_commands.version,
      tags => C#ejabberd_commands.tags,
      policy => C#ejabberd_commands.policy,
      desc => str(C#ejabberd_commands.desc),
      longdesc => case C#ejabberd_commands.longdesc of
                      keep_default_dont_inherit -> <<>>;
                      L -> str(L)
                  end,
      note => str(C#ejabberd_commands.note),
      args => case C#ejabberd_commands.args =:= D#ejabberd_commands.args of
                  true -> null;
                  false -> [arg(A) || A <- C#ejabberd_commands.args]
              end,
      args_desc => case C#ejabberd_commands.args_desc of
                       none -> null;
                       Ds -> [str(X) || X <- Ds]
                   end,
      args_example => example(C#ejabberd_commands.args_example),
      result => case C#ejabberd_commands.result =:= D#ejabberd_commands.result of
                    true -> null;
                    false -> arg(C#ejabberd_commands.result)
                end,
      result_desc => case C#ejabberd_commands.result_desc of
                         none -> null;
                         R -> str(R)
                     end}.

arg({Name, {list, El}}) -> #{name => Name, type => list, element => arg(El)};
arg({Name, {tuple, Els}}) -> #{name => Name, type => tuple, fields => [arg(E) || E <- Els]};
arg({Name, Type}) when is_atom(Type) -> #{name => Name, type => Type};
arg(Type) when is_atom(Type) -> #{name => Type, type => Type}.

example(none) -> null;
example(L) when is_list(L) -> [ex(X) || X <- L].

ex(X) when is_integer(X); is_atom(X); is_binary(X) -> X;
ex(X) when is_tuple(X) -> [ex(Y) || Y <- tuple_to_list(X)];
ex(X) when is_list(X) ->
    case X =/= [] andalso io_lib:printable_unicode_list(X) of
        true -> bin(X);
        false -> [ex(Y) || Y <- X]
    end;
ex(X) -> term(X).

module(Mod) ->
    IsMod = lists:prefix("mod_", atom_to_list(Mod))
        andalso erlang:function_exported(Mod, mod_doc, 0),
    case IsMod of
        false -> false;
        true ->
            Doc = Mod:mod_doc(),
            Defaults = try Mod:mod_options(<<"example.org">>) catch _:_ -> [] end,
            {true, #{name => Mod,
                     desc => text(maps:get(desc, Doc, <<>>)),
                     note => str(maps:get(note, Doc, <<>>)),
                     example => text(example_lines(maps:get(example, Doc, []))),
                     options => options(maps:get(opts, Doc, [])),
                     defaults => defaults(Defaults),
                     depends => depends(Mod)}}
    end.

depends(Mod) ->
    try [#{module => M, type => T} || {M, T} <- Mod:depends(<<"example.org">>, #{})]
    catch _:_ -> []
    end.

example_lines([{Title, Lines} | Rest]) ->
    ["# " ++ unicode:characters_to_list(Title) | Lines] ++ example_lines(Rest);
example_lines(Lines) -> Lines.

listener(Mod) ->
    case erlang:function_exported(Mod, listen_options, 0) of
        true -> {true, #{name => Mod, defaults => defaults(Mod:listen_options())}};
        false -> false
    end.

defaults(L) ->
    maps:from_list([case O of
                        {K, V} when is_atom(K) -> {K, term(V)};
                        K when is_atom(K) -> {K, null};
                        Other -> {term(Other), null}
                    end || O <- lists:reverse(L)]).

options(L) -> lists:map(fun option/1, L).
option({Name, #{desc := Desc} = M}) -> option({Name, M, []}, Desc);
option({Name, #{} = M}) -> option({Name, M, []}, <<>>);
option({Name, #{desc := Desc} = M, Sub}) -> option({Name, M, Sub}, Desc);
option({Name, M, Sub}) -> option({Name, M, Sub}, <<>>).
option({Name, M, Sub}, Desc) ->
    #{name => Name,
      value => str(maps:get(value, M, <<>>)),
      desc => text(Desc),
      note => str(maps:get(note, M, <<>>)),
      example => text(example_lines(maps:get(example, M, []))),
      options => options(Sub)}.

%% A description is one string or a list of lines/paragraphs.
text(<<>>) -> <<>>;
text([]) -> <<>>;
text(B) when is_binary(B) -> B;
text({_, _} = F) -> str(F);
text([H | _] = L) when is_integer(H) -> bin(L);
text(L) -> iolist_to_binary(lists:join(<<"\n">>, [str(X) || X <- L])).

str({Fmt, Args}) -> bin(io_lib:format(unicode:characters_to_list(Fmt), Args));
str(X) when is_binary(X) -> X;
str(X) when is_atom(X) -> atom_to_binary(X);
str(X) when is_list(X) -> bin(X).

bin(L) -> unicode:characters_to_binary(L).

term(T) when is_binary(T) -> T;
term(T) -> unicode:characters_to_binary(io_lib:format("~0tp", [T])).
