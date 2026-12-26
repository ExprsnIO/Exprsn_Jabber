FROM ejabberd/ecs:26.12
# Seeds the configuration volume the first time it is created.
COPY --chown=9000:9000 ejabberd.yml /home/ejabberd/conf/ejabberd.yml
