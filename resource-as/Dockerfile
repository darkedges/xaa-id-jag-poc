FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /workspace

COPY pom.xml ./
COPY idp-server/pom.xml idp-server/pom.xml
COPY resource-as/pom.xml resource-as/pom.xml
COPY resource-server/pom.xml resource-server/pom.xml
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    mvn -pl resource-as -am -DskipTests dependency:go-offline

COPY resource-as resource-as
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    mvn -pl resource-as -am -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /workspace/resource-as/target/resource-as-0.0.1-SNAPSHOT.jar app.jar
EXPOSE 9001
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
